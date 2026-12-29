#!/usr/bin/env tsx
/**
 * scripts/wave159-fq2-guard.ts — wave 159, round QZ pass 2, lane FQ2 (screen-fix lane R2). THE STUDIO, ITS GALLERY, ITS EDITOR, ITS
 * CREATE CHOICE AND THE LISTING PRESENTATION, held to the reviewers' findings (scores-after S1 studio; S2 studio-gallery,
 * studio-editor, studio-create-choice and the editor dialogs' open focus-trap question; S3 presentation).
 *
 *   A. THE EDITOR DIALOGS' TAB ORDER — the capture's keyboard walk ran 60 stops out of the conflict and restore dialogs without ever
 *      wrapping (after-07e7: {stops:60, orderEnded:false} at 1024 and 1440). Settled IN CODE: a model page (the shell, the editor's
 *      70 tools, the overlay and the dialog) is walked exactly as scripts/preview/capture.ts keyboardWalk walks a page (the click at
 *      1,1, the focus-start mark at the top of <body>, 60 presses, "ended" only on a return to the first stop), once with the
 *      PRE-FIX dialog (07e7: the overlay's onKeyDown trap, the inert walk at open only) and once with the dialog as it is now (the
 *      Modal's document-level Tab listener over the REAL dialogTabStops / nextDialogStop, the REAL holdInertOutside).
 *   B. THE GALLERY'S PREVIEWS — an empty photo slot draws "Your photo", an unplaced QR draws the editor's slot (never a scannable
 *      sample), the newsletter's figures print as labeled samples, an empty logo slot prints nothing.
 *   C. THE EDITOR — the print check names a missing logo (the export already refused it), the chapter numerals pass contrast on the
 *      default brand kit, the imprint says each sentence once, a design made for a logo-less kit starts with the slot hidden; the
 *      card's second line, its sample tag, the review banner, the blocker lines and the sample-photo effect under the dev double-run.
 *   D. THE STUDIO — a never-sent piece is not "Outcome unknown", step 06 counts hand-offs, the catalog opens on a grouping with more
 *      than one bucket, a card without a picture is a text card; the Create panel sits under the Catalog heading closed, the book's
 *      Create is there and says why it is off, Calculators is its own tab, a tick in the calculator SHOWS a field.
 *   E. THE PRESENTATION — the cover is titled in the brokerage's own color with its logo or initials; the no-seller line names a step.
 *
 * Run:  NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-fq2-guard.ts   (npm run test:wave159-fq2 — no react-server condition:
 *       it renders client components, as test:wave159-ff and test:wave159-fd do)
 * Base: W159FQ2_ROOT=<the round-QZ base tree> … — every NEGATIVE is RED there; every POSITIVE CONTROL is green on both trees.
 * Last lines: N passed, M failed · WAVE159_FQ2_PASS | WAVE159_FQ2_FAIL · BLIND SPOTS
 * SIMULATED: no database, no network (every request refused and counted); brands, people and listings are invented here.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
// PROOF REACH: the modules below load at runtime from W159FQ2_ROOT (load()); these erased type-only imports state the dependency.
import type {} from "../lib/design-studio/design-document"
import type {} from "../lib/marketing/content-catalog"

const ROOT = process.env.W159FQ2_ROOT || process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
async function t(name: string, body: () => Promise<boolean | [boolean, unknown]> | boolean | [boolean, unknown]) {
  try { const r = await body(); if (Array.isArray(r)) check(name, r[0], r[1]); else check(name, r) } catch (e) { check(name, false, `could not run: ${String((e as Error)?.message ?? e).slice(0, 300)}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))
const need = (o: any, name: string, where: string) => { if (o?.__err) throw new Error(`${where} did not load: ${o.__err}`); const v = o?.[name]; if (v === undefined) throw new Error(`${where}.${name} is absent in this tree`); return v }

const EDITOR = "app/dashboard/marketing/studio/components/design-studio-editor.tsx"
const CCC = "app/dashboard/marketing/studio/components/content-command-center.tsx"
const PDF_STUDIO = "app/dashboard/marketing/studio/components/artifact-pdf-studio.tsx"
const CLIENT = "app/dashboard/marketing/studio/marketing-studio-client.tsx"
const CALC = "app/components/calculators/CalculatorStudio.tsx"
const DOC = "lib/design-studio/design-document.ts"
const STORE = "lib/design-studio/design-store.ts"
const CATALOG = "lib/marketing/content-catalog.ts"
const VIEWER = "app/dashboard/listings/presentations/[id]/presentation-viewer.tsx"
const PRES_PAGE = "app/dashboard/listings/presentations/[id]/page.tsx"

// ── seams (installed BEFORE any app module loads): Next-only specifiers and the server actions the studio and the viewer import are
// inert stubs — nothing in them is called; the pure functions and components below are the real ones ───────────────────────────
const NET: string[] = []
globalThis.fetch = (async (url: unknown) => { NET.push(String(url).slice(0, 80)); throw new Error("network refused by the proof") }) as typeof fetch
const G = globalThis as any
G.__FQ2 = { React: null as any }
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": "export default function Link(p) { const R = globalThis.__FQ2.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }",
  "next/navigation": "export const usePathname = () => '/dashboard/marketing/studio'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }",
  "next/dynamic": "export default function dynamic() { return function Dynamic() { return null } }",
}
function actionStub(file: string): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "proof stub" })`).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const alias = (spec: string): string | null => spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const parent = String(ctx?.parentURL ?? "")
    const fromScreen = parent.includes("/app/dashboard/marketing/studio/") || parent.includes("/app/dashboard/listings/presentations/")
    if (spec.startsWith("@/") && ((spec.startsWith("@/app/actions/") && fromScreen) || spec === "@/lib/marketing/campaign-registry")) {
      const a = alias(spec); if (a) return { url: dataUrl(actionStub(a)), shortCircuit: true }
    }
    const aliased = spec.startsWith("@/") ? alias(spec) : null
    return next(aliased ? pathToFileURL(aliased).href : spec, ctx)
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const quiet = async <T = any,>(f: () => Promise<T>): Promise<T> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await f() } finally { console.warn = w; console.error = e; console.log = l }
}

// ── fixtures (invented) ──────────────────────────────────────────────────────────────────────────────────────────────────────
const BRAND = { brokerageName: "Tidewater Lane Realty LLC", displayName: "Tidewater Lane Homes", agentName: "Rowan Pike", phone: "(555) 013-4400", website: "tidewater.example", tagline: null, licenseLine: "License # SA-0077112 (FL)", brokerageLicenseLine: null, primary: "#123d5a", secondary: "#d8c08a", accent: "#2e8a7a", logoUrl: "https://store.fixture.test/a/logo.png", fairHousing: "Equal Housing Opportunity.", fontFamily: null }
const NO_LOGO = { ...BRAND, logoUrl: null }
// the platform's DEFAULT brand kit colors (lib/branding/resolve-brand-context.ts DEFAULT_PRIMARY_COLOR / _SECONDARY_ / _ACCENT_)
const DEFAULT_KIT = { ...BRAND, primary: "#0F172A", secondary: "#64748B", accent: "#F59E0B" }

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// A. A MODEL PAGE AND THE CAPTURE'S KEYBOARD WALK
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const NATIVE = new Set(["BUTTON", "INPUT", "SELECT", "TEXTAREA", "SUMMARY"])
const splitSel = (sel: string) => sel.split(",").map((s) => s.trim()).filter(Boolean)
/** One compound selector of the kinds the dialog code uses: `tag`, `[a]`, `[a='v']`, `tag:not([a])`, `[a]:not([a='v'])`. */
function matchSel(e: El, sel: string): boolean {
  const m = /^([a-zA-Z]*)(.*)$/.exec(sel)!
  if (m[1] && e.tagName !== m[1].toUpperCase()) return false
  for (const c of m[2].matchAll(/(:not\()?\[([a-z-]+)(?:=(['"]?)([^'"\]]*)\3)?\]\)?/g)) {
    const has = e.attrs.has(c[2]) && (c[4] === undefined || e.attrs.get(c[2]) === c[4])
    if (c[1] ? has : !has) return false
  }
  return true
}
class El {
  tagName: string; label: string; attrs = new Map<string, string>(); children: El[] = []; parentElement: El | null = null; laidOut = true
  constructor(tag: string, label = "", attrs: Record<string, string> = {}, kids: El[] = []) {
    this.tagName = tag.toUpperCase(); this.label = label
    for (const [k, v] of Object.entries(attrs)) this.attrs.set(k, v)
    for (const k of kids) this.append(k)
  }
  append(k: El, before?: El): El { k.parentElement = this; const i = before ? this.children.indexOf(before) : -1; if (i >= 0) this.children.splice(i, 0, k); else this.children.push(k); return k }
  remove() { const p = this.parentElement; if (p) p.children.splice(p.children.indexOf(this), 1); this.parentElement = null }
  get tabIndex(): number { const v = this.attrs.get("tabindex"); if (v !== undefined) return Number(v); return NATIVE.has(this.tagName) || (this.tagName === "A" && this.attrs.has("href")) ? 0 : -1 }
  get disabled() { return this.attrs.has("disabled") }
  get hidden() { return this.attrs.has("hidden") }
  hasAttribute(n: string) { return this.attrs.has(n) }
  setAttribute(n: string, v: string) { this.attrs.set(n, v) }
  removeAttribute(n: string) { this.attrs.delete(n) }
  closest(sel: string): El | null { const ps = splitSel(sel); for (let e: El | null = this; e; e = e.parentElement) if (ps.some((p) => matchSel(e!, p))) return e; return null }
  getClientRects() { return this.laidOut ? [{}] : [] }
  descendants(): El[] { const out: El[] = []; const walk = (e: El) => { for (const c of e.children) { out.push(c); walk(c) } }; walk(this); return out }
  querySelectorAll(sel: string): El[] { const ps = splitSel(sel); return this.descendants().filter((d) => ps.some((p) => matchSel(d, p))) }
  contains(o: El | null): boolean { for (let e = o; e; e = e.parentElement) if (e === this) return true; return false }
}
type World = { variant: "pre-fix" | "now"; body: El; overlay: El; dialog: El; editor: El; active: El | null; watchers: Array<() => void>; seam: any }
const order = (w: World) => w.body.descendants()
/** `b` comes after `a` in the document (compareDocumentPosition & FOLLOWING, a descendant included) */
const follows = (w: World) => (a: El, b: El) => { const o = order(w); return o.indexOf(b) > o.indexOf(a) }
function focus(w: World, e: El | null): void { if (e && !e.closest("[inert]") && (e.tabIndex >= 0 || e.attrs.has("tabindex"))) w.active = e }
/** The browser's own sequential order: tabindex ≥ 0, not disabled, nothing inert or hidden above it, laid out; past the last stop
 *  focus leaves the document (activeElement = <body>), and the next press enters at the first stop. */
function browserNext(w: World, back: boolean): El | null {
  const o = order(w)
  const stops = o.filter((e) => e.tabIndex >= 0 && !e.disabled && !e.closest("[inert], [hidden]") && e.laidOut)
  if (!w.active) return (back ? stops[stops.length - 1] : stops[0]) ?? null
  const i = o.indexOf(w.active)
  return (back ? [...stops].reverse().find((s) => o.indexOf(s) < i) : stops.find((s) => o.indexOf(s) > i)) ?? null
}
/** THE PRE-FIX TRAP, as base-qz3 design-studio-editor.tsx:2267-2273 wrote it: an onKeyDown on the OVERLAY (so it ran only while
 *  focus was already inside), its list every enabled button/input/select/textarea and any tabindex but -1, acting only on that
 *  list's last (Tab) or first (Shift+Tab) element. */
function preFixTrap(w: World, back: boolean): boolean {
  if (!w.active || !w.overlay.contains(w.active)) return false
  const f = w.dialog.querySelectorAll("button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])")
  if (!f.length) return false
  const first = f[0], last = f[f.length - 1]
  if (back && (w.active === first || w.active === w.dialog)) { focus(w, last); return true }
  if (!back && w.active === last) { focus(w, first); return true }
  return false
}
function pressTab(w: World, back = false) {
  if (w.variant === "now") {
    // THE MODAL'S document-level capture listener (design-studio-editor.tsx Modal → onTab), on the real seam functions
    const stops = w.seam.dialogTabStops(w.dialog)
    const next = w.seam.nextDialogStop(stops, w.active ?? w.body, back, follows(w))
    focus(w, next ?? w.dialog)
    return
  }
  if (preFixTrap(w, back)) return
  w.active = browserNext(w, back)
}
const mutated = (w: World) => { for (const f of [...w.watchers]) f(); if (w.active?.closest("[inert]")) w.active = null /* focus fix-up */ }
function buildWorld(variant: World["variant"], seam: any, dialogKids: () => El[]): World {
  const body = new El("body")
  const app = body.append(new El("div", "app"))
  app.append(new El("nav", "shell", {}, [new El("a", "Skip to main content", { href: "#main" }), ...Array.from({ length: 30 }, (_, i) => new El("a", `Nav ${i + 1}`, { href: `/n${i}` }))]))
  const editor = app.append(new El("main", "editor"))
  editor.append(new El("div", "editor tools", {}, Array.from({ length: 70 }, (_, i) => new El("button", `Tool ${i + 1}`))))
  const overlay = editor.append(new El("div", "overlay"))
  const dialog = overlay.append(new El("div", "dialog", { role: "dialog", "aria-modal": "true", tabindex: "-1" }, dialogKids()))
  const w: World = { variant, body, overlay, dialog, editor, active: null, watchers: [], seam }
  // the dialog OPENS: everything outside it is made inert — and, now, HELD (re-applied on every change to the page)
  const opened = seam.inertOutside(overlay)
  if (variant === "now") seam.holdInertOutside(overlay, opened, (cb: () => void) => { w.watchers.push(cb); return () => { w.watchers.splice(w.watchers.indexOf(cb), 1) } })
  focus(w, dialog) // focusFirst={false}: the dialog itself
  return w
}
/** scripts/preview/capture.ts keyboardWalk, step for step: blur; the click at (1, 1) lands on the overlay, whose onMouseDown keeps
 *  focus in the dialog; the focus-start mark goes in at the top of <body> and is focused (synchronously — the page watch runs
 *  after); then up to 60 Tabs, the walk ENDED only when it returns to its first stop, a press on the same element not a stop. */
function harnessWalk(w: World) {
  w.active = null
  focus(w, w.dialog)
  const mark = new El("span", "", { tabindex: "-1", "data-harness-focus-start": "" })
  w.body.append(mark, w.body.children[0])
  focus(w, mark)
  const startedAtTop = w.active === mark
  mutated(w)
  const seen: El[] = []
  let stops = 0, orderEnded = false, last: El | null = null, run = 0, outside = 0
  for (let i = 0; i < 60; i++) {
    pressTab(w)
    if (mark.parentElement && w.active !== mark) { mark.remove(); mutated(w) } // the mark removes itself once focus has left it
    const el = w.active
    if (!el) continue
    if (seen.length > 1 && el === seen[0]) { orderEnded = true; break }
    if (el === last) { if (++run >= 8) break; continue }
    last = el; run = 1; stops++
    if (!w.dialog.contains(el)) outside++
    seen.push(el)
  }
  return { stops, orderEnded, outside, startedAtTop, firstStop: seen[0]?.label ?? null, labels: [...new Set(seen.map((s) => s.label))].slice(0, 8) }
}
// the two shapes that reproduce the capture's figures (cause unresolved on the live page — see BLIND SPOTS)
const lateNodeDialog = () => [new El("p", "Revision 4 was saved by a colleague"), new El("button", "Load the latest save"), new El("button", "Merge both"), new El("button", "Cancel")]
const linkFirstDialog = () => [new El("a", "See what changed", { href: "#changes" }), new El("button", "Load the latest save"), new El("button", "Cancel")]
const mountLateNode = (w: World) => { const toast = new El("div", "toast", { role: "status" }, [new El("button", "Undo")]); w.editor.append(toast, w.overlay); mutated(w) }

async function main() {
  const React = await import("react")
  G.__FQ2.React = React
  // a tree outside this checkout (W159FQ2_ROOT) is compiled with the classic JSX transform (tsx applies this tsconfig only to its own
  // files), which reads a global React — so the base renders, and is judged on what it draws rather than on a missing global
  G.React = React
  const { renderToStaticMarkup } = await import("react-dom/server")
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  const ED = await quiet(() => load(EDITOR))
  const seamE = ED?.designStudioEditorProofSeam ?? { __err: ED?.__err ?? "designStudioEditorProofSeam absent" }
  const D = await quiet(() => load(DOC))
  const CAT = await quiet(() => load(CATALOG))
  const CC = await quiet(() => load(CCC))
  const PDF = await quiet(() => load(PDF_STUDIO))
  const PV = await quiet(() => load(VIEWER))
  const TC = await quiet(() => load("lib/design-studio/template-copy.ts"))
  for (const [n, m] of [["editor", ED], ["design-document", D], ["content-catalog", CAT], ["command center", CC], ["pdf studio", PDF], ["viewer", PV]] as const) if (m?.__err) console.log(`  (${n} did not load: ${m.__err})`)

  section("A · the editor dialogs' Tab order — the capture's keyboard walk, on a model page")
  // POSITIVE CONTROLS: the walk recognizes the leak. Both run on the PRE-FIX dialog with the real inertOutside (present on both trees).
  await t("POSITIVE CONTROL · a node mounted OUTSIDE the dialog after it opened (a toast) is reached first, and the pre-fix trap then cycles the dialog forever — {stops:60, orderEnded:false}, the capture's own figures", () => {
    const w = buildWorld("pre-fix", { inertOutside: need(seamE, "inertOutside", "designStudioEditorProofSeam") }, lateNodeDialog)
    mountLateNode(w)
    const r = harnessWalk(w)
    return [r.stops === 60 && !r.orderEnded && r.outside === 1 && r.firstStop === "Undo", r]
  })
  await t("POSITIVE CONTROL · a first stop the pre-fix trap's list did not hold (a link) is never returned to: the trap wraps to its own first button — {stops:60, orderEnded:false}", () => {
    const w = buildWorld("pre-fix", { inertOutside: need(seamE, "inertOutside", "designStudioEditorProofSeam") }, linkFirstDialog)
    const r = harnessWalk(w)
    return [r.stops === 60 && !r.orderEnded && r.firstStop === "See what changed", r]
  })
  await t("A1 NEGATIVE · with a node mounted outside after open, the walk now stays in the dialog and ENDS on its first stop: stops = the dialog's 3 stops, orderEnded true, 0 outside (the late node is made inert by the held walk, and Tab is the dialog's own order)", () => {
    const seam = { inertOutside: need(seamE, "inertOutside", "s"), holdInertOutside: need(seamE, "holdInertOutside", "designStudioEditorProofSeam"), dialogTabStops: need(seamE, "dialogTabStops", "designStudioEditorProofSeam"), nextDialogStop: need(seamE, "nextDialogStop", "designStudioEditorProofSeam") }
    const w = buildWorld("now", seam, lateNodeDialog)
    mountLateNode(w)
    const toastInert = !!w.editor.children.find((c) => c.label === "toast")?.hasAttribute("inert")
    const r = harnessWalk(w)
    return [r.stops === 3 && r.orderEnded && r.outside === 0 && toastInert && r.firstStop === "Load the latest save", { ...r, toastInert }]
  })
  await t("A2 NEGATIVE · a link as the dialog's first stop is IN the cycle: the walk returns to it and ends (stops 3, orderEnded true)", () => {
    const seam = { inertOutside: need(seamE, "inertOutside", "s"), holdInertOutside: need(seamE, "holdInertOutside", "s"), dialogTabStops: need(seamE, "dialogTabStops", "designStudioEditorProofSeam"), nextDialogStop: need(seamE, "nextDialogStop", "designStudioEditorProofSeam") }
    const r = harnessWalk(buildWorld("now", seam, linkFirstDialog))
    return [r.stops === 3 && r.orderEnded && r.outside === 0 && r.firstStop === "See what changed", r]
  })
  await t("A3 NEGATIVE · the dialog's stops are its SEQUENTIAL ones: a roving radio's tabindex -1 options, a disabled, a hidden and an unrendered button are not stops; Tab wraps last → first, Shift+Tab first → last, and from outside Tab enters at the first stop after focus, Shift+Tab at the last", () => {
    const stopsOf = need(seamE, "dialogTabStops", "designStudioEditorProofSeam"), next = need(seamE, "nextDialogStop", "designStudioEditorProofSeam")
    const yours = new El("button", "Yours", { role: "radio", tabindex: "-1" }), theirs = new El("button", "Theirs", { role: "radio", tabindex: "0" }), save = new El("button", "Save the merge")
    const off = new El("button", "Export", { disabled: "" }), hid = new El("button", "Hidden", { hidden: "" }), gone = new El("button", "Unrendered"); gone.laidOut = false
    const inHidden = new El("div", "", { "aria-hidden": "true" }, [new El("button", "Decorative")])
    const page = new El("body", "", {}, [new El("button", "Behind"), new El("div", "dialog", {}, [yours, theirs, off, save, hid, gone, inHidden])])
    const dialog = page.children[1], before = page.children[0]
    const s = stopsOf(dialog) as El[]
    const f = (a: El, b: El) => { const o = page.descendants(); return o.indexOf(b) > o.indexOf(a) }
    const r = { stops: s.map((x) => x.label), wrap: next(s, save, false, f)?.label, backWrap: next(s, theirs, true, f)?.label, fromBehind: next(s, before, false, f)?.label, backFromBehind: next(s, before, true, f)?.label, fromNull: next(s, null, false, f)?.label, none: next([], save, false, f) }
    return [JSON.stringify(r.stops) === JSON.stringify(["Theirs", "Save the merge"]) && r.wrap === "Theirs" && r.backWrap === "Save the merge" && r.fromBehind === "Theirs" && r.backFromBehind === "Save the merge" && r.fromNull === "Theirs" && r.none === null, r]
  })
  await t("A4 NEGATIVE · (source, stripped) the Modal owns Tab at the DOCUMENT, for the topmost modal only: a capture keydown listener that focuses nextDialogStop over dialogTabStops, removed on close; the overlay's onKeyDown no longer traps (Escape only)", () => {
    const c = code(EDITOR)
    const modal = c.slice(c.indexOf("function Modal("), c.indexOf("function Shell("))
    const ok = /document\.addEventListener\("keydown", onTab, true\)/.test(modal) && /document\.removeEventListener\("keydown", onTab, true\)/.test(modal)
      && /nextDialogStop\(stops, active, e\.shiftKey,/.test(modal) && /dialogTabStops<HTMLElement>\(ref\.current\)/.test(modal)
      && /openModals\[openModals\.length - 1\] !== token/.test(modal) && /holdInertOutside\(/.test(modal) && !/\btrap\(e\)/.test(modal)
    return [ok, modal.slice(0, 200)]
  })

  section("B · the gallery's previews — finished pieces, nothing promised that the design lacks")
  const templates = (): any[] => need(D, "DESIGN_TEMPLATES", "design-document")
  const thumb = (doc: any, brand: any, o: any = {}) => need(D, "designGalleryThumbnail", "design-document")(doc, brand, { listing: null, origin: "", pixelWidth: 240, samplePhotos: null, ...o })
  const layers = (doc: any) => doc.pages.flatMap((p: any) => p.layers)
  const withPhotoSlot = () => templates().find((x) => { const d = x.build(); return layers(d.pages.length ? { pages: [d.pages[0]] } : d).some((l: any) => l.kind === "image" && l.role === "photo" && !l.hidden) })
  await t("B1 NEGATIVE · an empty photo slot in the gallery's preview draws the slot itself — a photograph glyph and \"Your photo\" (it drew nothing: a bare gradient); the export and the editor keep their own (nothing; \"Choose a photo\")", () => {
    const tpl = withPhotoSlot(); const doc = tpl.build()
    const r = thumb(doc, BRAND)
    const pageSvg = need(D, "pageSvg", "design-document")
    const exp = pageSvg(doc, 0, { brand: BRAND, listing: null, images: {}, mode: "export" }), ed = pageSvg(doc, 0, { brand: BRAND, listing: null, images: {}, mode: "editor" })
    return [/data-photo-slot="empty"/.test(r.svg) && /Your photo/.test(r.svg) && !r.samplePhotos && !/data-photo-slot/.test(exp) && /Choose a photo/.test(ed) && !/data-photo-slot/.test(ed), { tpl: tpl.id, preview: /data-photo-slot/.test(r.svg), exp: /data-photo-slot/.test(exp) }]
  })
  await t("B2 POSITIVE CONTROL · given sample photographs, the same slot draws the photograph (no slot glyph there) and the card may claim sample photos", () => {
    const tpl = withPhotoSlot(); const px = "data:image/png;base64,iVBORw0KGgo="
    const r = thumb(tpl.build(), BRAND, { samplePhotos: { photos: [px, px], portrait: px } })
    return [r.samplePhotos && /<image /.test(r.svg), { samplePhotos: r.samplePhotos }]
  })
  await t("B3 NEGATIVE · an UNPLACED QR code previews as the editor's slot (\"Your QR code\"), never a scannable sample code — and the sample has no scan address to print", () => {
    const withQr = templates().filter((x) => layers(x.build()).some((l: any) => l.kind === "qr"))
    const rows = withQr.map((x) => { const d = x.build(); const pi = d.pages.findIndex((p: any) => p.layers.some((l: any) => l.kind === "qr" && !l.hidden)); const r = pi < 0 ? null : thumb(d, BRAND, { pageIndex: pi }); return { id: x.id, slot: !!r && /data-qr-slot="unplaced"/.test(r.svg) && /Your QR code/.test(r.svg) } })
    const sample = need(D, "DESIGN_GALLERY_SAMPLE", "design-document")
    return [withQr.length > 0 && rows.every((r) => r.slot) && !("scanUrl" in sample), { templates: withQr.length, missing: rows.filter((r) => !r.slot).map((r) => r.id), scanUrl: (sample as any).scanUrl ?? null }]
  })
  await t("B4 NEGATIVE · a page that prints market figures previews them as LABELED samples (sampleFigures, the four figures drawn, the source says sample) and is not tagged \"Sample listing\" when no listing prints", () => {
    const withMarket = templates().filter((x) => layers({ pages: [x.build().pages[0]] }).some((l: any) => l.kind === "field" && !l.hidden && String(l.field).startsWith("market.") && l.field !== "market.source"))
    const rows = withMarket.map((x) => { const r = thumb(x.build(), BRAND); return { id: x.id, figures: r.sampleFigures === true && /\$462,500/.test(r.svg), sampleListing: r.sampleListing } })
    const tag = need(seamE, "galleryTag", "designStudioEditorProofSeam")
    return [withMarket.length > 0 && rows.every((r) => r.figures) && rows.some((r) => r.sampleListing === false && !/listing/.test(tag({ sampleListing: r.sampleListing, sampleFigures: true, samplePhotos: false }) ?? "")), rows]
  })
  await t("B5 NEGATIVE · an EMPTY LOGO slot prints nothing on the piece: the preview draws no slot and no words, the editor draws a quiet guide frame — never \"No logo in your brand kit\" on the brochure", () => {
    const withLogo = templates().filter((x) => layers(x.build()).some((l: any) => l.kind === "image" && l.role === "logo" && !l.hidden))
    const pageSvg = need(D, "pageSvg", "design-document")
    const bad = withLogo.filter((x) => { const d = x.build(); const pi = d.pages.findIndex((p: any) => p.layers.some((l: any) => l.kind === "image" && l.role === "logo" && !l.hidden)); const ed = pageSvg(d, pi, { brand: NO_LOGO, listing: null, images: {}, mode: "editor" }); const pv = thumb(d, NO_LOGO, { pageIndex: pi }).svg; return /No logo in your brand kit/.test(ed + pv) || !/data-logo-slot="empty"/.test(ed) || /data-logo-slot/.test(pv) })
    return [withLogo.length > 0 && bad.length === 0, { templates: withLogo.length, bad: bad.map((x) => x.id) }]
  })

  section("C · the editor — the print check, the template's own contrast, the imprint, the card, the review view")
  const logoDoc = () => templates().find((x) => layers(x.build()).some((l: any) => l.kind === "image" && l.role === "logo" && !l.hidden))!.build()
  const blockers = (doc: any, brand: any) => need(D, "printQaBlockerList", "design-document")(doc, brand) as Array<{ message: string }>
  await t("C1 NEGATIVE · a SHOWN logo slot when the kit has no logo is a print-check line (\"your brand kit has no logo — add one in Brand, or hide this layer\"), so the count is what the export refuses; a kit WITH a logo has no such line", () => {
    const d = logoDoc()
    const without = blockers(d, NO_LOGO).filter((b) => /your brand kit has no logo/.test(b.message)), withLogo = blockers(d, BRAND).filter((b) => /your brand kit has no logo/.test(b.message))
    return [without.length > 0 && withLogo.length === 0 && /hide this layer/.test(without[0].message), { without: without.length, withLogo: withLogo.length }]
  })
  await t("C2 NEGATIVE · a design made for a logo-less kit starts with every logo slot and its white plate HIDDEN (kept in Layers), so it opens with no logo line; a kit with a logo gets the document back unchanged", () => {
    const strip = need(D, "designWithoutMissingLogo", "design-document")
    const d = logoDoc(), made = strip(d, NO_LOGO)
    const slots = (x: any) => layers(x).filter((l: any) => (l.kind === "image" && l.role === "logo") || (l.kind === "shape" && /^logo plate$/i.test(String(l.name ?? ""))))
    const ok = slots(d).length > 0 && slots(made).length === slots(d).length && slots(made).every((l: any) => l.hidden) && layers(made).length === layers(d).length
      && !blockers(made, NO_LOGO).some((b) => /your brand kit has no logo/.test(b.message)) && strip(d, BRAND) === d
    return [ok, { slots: slots(d).length }]
  })
  await t("C3 NEGATIVE · (source, stripped) the store's createDesign reads the kit and applies designWithoutMissingLogo — the gallery's preview and the design made from it are the same page", () => {
    const c = code(STORE); const body = c.slice(c.indexOf("export async function createDesign("), c.indexOf("export async function", c.indexOf("export async function createDesign(") + 30))
    return [/designWithoutMissingLogo\(doc, kit\)/.test(body) && /\.catch\(\(\) => null\)/.test(body), body.length]
  })
  // the contrast rows the print check prints for a doc stripped to its panels and the chapter heads (so the 14-row list cannot hide one)
  const contrastRows = (doc: any, brand: any): string[] => {
    const html: string = need(D, "printQaPanelHtml", "design-document")(doc, brand)
    return [...html.matchAll(/data-qa-code="contrast"[^>]*>([\s\S]*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim())
  }
  const chapterOnly = (doc: any, recolor: string | null) => ({ ...doc, pages: doc.pages.map((p: any) => ({ ...p, layers: p.layers.filter((l: any) => l.kind === "shape" || /^Chapter \d+$/.test(String(l.name ?? ""))).map((l: any) => recolor && /^Chapter \d+$/.test(String(l.name)) && l.kind === "text" ? { ...l, color: recolor } : l) })) })
  const withChapters = () => templates().filter((x) => layers(x.build()).some((l: any) => l.kind === "text" && /^Chapter \d+$/.test(String(l.name ?? ""))))
  await t("C4 POSITIVE CONTROL · the finder reads a chapter numeral set in the ACCENT (amber #F59E0B) on a light panel as a contrast warning (the pre-fix template, rebuilt here)", () => {
    const rows = withChapters().flatMap((x) => contrastRows(chapterOnly(x.build(), "brand:accent"), DEFAULT_KIT).filter((r) => /"Chapter \d+"/.test(r)))
    return [rows.length > 0, rows.slice(0, 2)]
  })
  await t("C5 NEGATIVE · on the DEFAULT brand kit every template's chapter numerals pass its own print check (\"Chapter 2\" and \"Chapter 3\" were 2.1:1)", () => {
    const rows = withChapters().flatMap((x) => contrastRows(chapterOnly(x.build(), null), DEFAULT_KIT).filter((r) => /"Chapter \d+"/.test(r)).map((r) => `${x.id}: ${r.slice(0, 90)}`))
    return [withChapters().length > 0 && rows.length === 0, { templates: withChapters().length, rows: rows.slice(0, 3) }]
  })
  await t("C6 NEGATIVE · the imprint says each sentence ONCE — a kit's fair-housing line that repeats the listing disclaimer's \"deemed reliable but not guaranteed\" prints it once; the disclaimer's other sentence stays", () => {
    const imprint = layers(templates().find((x) => layers(x.build()).some((l: any) => l.kind === "imprint" && l.disclaimers.includes("listing_facts")))!.build()).find((l: any) => l.kind === "imprint" && l.disclaimers.includes("listing_facts"))
    const words = (brand: any) => (need(D, "imprintLines", "design-document")(imprint, brand) as Array<{ text: string }>).map((x) => x.text).join(" ").replace(/\s+/g, " ")
    const dup = words({ ...BRAND, fairHousing: "Equal Housing Opportunity. All information deemed reliable but not guaranteed." })
    const n = (dup.match(/deemed reliable but not guaranteed/gi) ?? []).length
    return [n === 1 && /Buyers should verify/.test(dup) && /Equal Housing Opportunity/.test(dup), { n, dup: dup.slice(0, 220) }]
  })
  await t("C7 NEGATIVE · the tri-fold's flap names the VISIT, not an \"Open house\" it has no day for", () => {
    const label = TC?.LISTING_TRIFOLD_COPY?.flapVisitLabel
    return [typeof label === "string" && !/open house/i.test(label), label]
  })
  await t("C8 NEGATIVE · every gallery card's second line says the type once, then the size WITHOUT the printer's parenthesis (\"Story or reel cover · Story / reel cover 1080×1920\"; \"Tri-fold on Letter landscape (roll fold, 3.625 in tuck panel)\")", () => {
    const sub = need(seamE, "galleryCardSub", "designStudioEditorProofSeam"), T = need(D, "DESIGN_ARTIFACT_TYPES", "d"), Z = need(D, "DESIGN_SIZES", "d")
    const words = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4)
    const bad = templates().map((x) => { const type = T[x.artifactType].label as string, s = sub(type, Z[x.size].label) as string; const rest = s.slice(type.length + 3); return { id: x.id, s, bad: !s.startsWith(`${type} · `) || /\(/.test(rest) || words(rest).some((w) => words(type).includes(w)) } }).filter((r) => r.bad)
    // POSITIVE CONTROL inline: the finder flags the pre-fix line for the story cover and the tri-fold
    const old = (x: any) => `${T[x.artifactType].label} · ${Z[x.size].label}`
    const flagged = templates().filter((x) => ["story_cover", "brochure"].includes(x.artifactType)).some((x) => /\(/.test(old(x)) || words(old(x).split(" · ")[1]).some((w: string) => words(T[x.artifactType].label).includes(w)))
    return [bad.length === 0 && flagged, { bad: bad.slice(0, 3), flagged }]
  })
  await t("C9 NEGATIVE · the card's tag names every sample it DREW and nothing it did not", () => {
    const tag = need(seamE, "galleryTag", "designStudioEditorProofSeam")
    return [tag({ sampleListing: false, sampleFigures: true, samplePhotos: true }) === "Sample figures and photos" && tag({ sampleListing: true, sampleFigures: false, samplePhotos: true }) === "Sample listing and photos" && tag({ sampleListing: false, sampleFigures: false, samplePhotos: false }) === null && tag({ sampleListing: true, sampleFigures: true, samplePhotos: true }) === "Sample listing, figures and photos", "tags"]
  })
  await t("C10 NEGATIVE · the review view (below 1024 px) never offers an export its own gate refuses: with blockers it says export unlocks once they are fixed on a wider screen; with none it offers the export", () => {
    const can = need(seamE, "reviewCanDo", "designStudioEditorProofSeam")
    return [!/export it/.test(can(6)) && /Export unlocks/.test(can(6)) && /export it/.test(can(0)), [can(6), can(0)]]
  })
  await t("C11 NEGATIVE · each review blocker names its side ONCE (\"Outside (page 1)\") and then what to do — the old list printed \"Page 1: Page 1 (outside), …\"", () => {
    const line = need(seamE, "blockerLine", "designStudioEditorProofSeam")
    const tri = templates().find((x) => x.size === "trifold_letter")!.build()
    const list = blockers(tri, BRAND)
    const lines = list.map((b) => line(b.message, tri.pages.length > 1))
    const oldDup = list.some((b) => /^Page (\d+): Page \1\b/.test(`Page ${/^Page (\d+)/.exec(b.message)?.[1] ?? 0}: ${b.message}`)) // POSITIVE CONTROL: the old prefix doubles
    return [list.length > 0 && oldDup && lines.every((l: any) => !/^Page \d+/.test(l.text)) && lines.some((l: any) => /^(Outside|Inside) \(page \d+\)$/.test(l.where ?? "")), lines.slice(0, 2)]
  })
  await t("C12 NEGATIVE · the gallery's sample photographs ARRIVE under React's development double-run (mount → cleanup → mount): the loader runs, the still-mounted run sets them once", async () => {
    const effect = need(seamE, "sampleGalleryPhotosEffect", "designStudioEditorProofSeam")
    let resolve!: (v: any) => void
    const shared = new Promise<any>((r) => { resolve = r })
    const set: any[] = []
    const c1 = effect(true, () => shared, (v: any) => set.push(v)); c1?.()
    effect(true, () => shared, (v: any) => set.push(v))
    const off = effect(false, () => { throw new Error("loaded while disabled") }, (v: any) => set.push(v))
    resolve({ photos: ["data:image/jpeg;base64,AA=="], portrait: null }); await shared; await new Promise((r) => setTimeout(r, 0))
    // POSITIVE CONTROL: the pre-fix effect (base-qz3 design-studio-editor.tsx:2313-2317 — a `started` ref and an early return) loses them
    const ref = { started: false }, lost: any[] = []
    const pre = (load: () => Promise<any>) => { if (ref.started) return undefined; ref.started = true; let live = true; void load().then((r) => { if (live && r) lost.push(r) }); return () => { live = false } }
    pre(() => shared)?.(); pre(() => shared); await new Promise((r) => setTimeout(r, 0))
    return [set.length === 1 && off === undefined && lost.length === 0, { set: set.length, lost: lost.length }]
  })

  section("D · the studio — the catalog's words, its flow, its cards, the Create panel, the calculator")
  await t("D1 NEGATIVE · a piece that rides NO channel and carries only a production record is \"Draft, status not recorded\" (a draft), never \"Outcome unknown\" beside \"Channels: none yet\"; a piece with a channel, a send receipt or no channel record stays unknown", () => {
    const life = need(CAT?.contentCatalogProofSeam ?? CAT, "catalogLifecycle", "contentCatalogProofSeam")
    const row = (o: any) => ({ status: "outcome_unknown", receipts: [{ kind: "produced", ref: null, at: "2026-12-01T10:00:00Z" }], scheduledAt: null, ...o })
    const now = "2026-12-20T10:00:00Z"
    const a = life(row({ channels: [] }), now), b = life(row({ channels: ["email"] }), now), c = life(row({ channels: [], receipts: [{ kind: "sent", ref: "m-1", at: "2026-12-02T10:00:00Z" }] }), now), d = life(row({}), now)
    return [a.stage === "draft" && a.label === "Draft, status not recorded" && !/approved/i.test(a.label + a.evidence) && b.stage === "unknown" && c.stage === "unknown" && d.stage === "unknown", { a: a.label, b: b.stage, c: c.stage, d: d.stage }]
  })
  const seamC = CC?.contentCommandCenterProofSeam ?? { __err: CC?.__err ?? "contentCommandCenterProofSeam absent" }
  await t("D2 NEGATIVE · step 06 counts the pieces HANDED OFF (sent, delivered, recovered) and how many a delivery receipt proves — a production record is not a receipt", () => {
    const step = need(seamC, "handedOffStep", "contentCommandCenterProofSeam")
    const s = (stage: string) => ({ lifecycle: { stage } })
    const a = step([s("sent"), s("draft"), s("delivered"), s("ready")]), b = step([s("draft"), s("ready")])
    return [a.count === 2 && a.unit === "handed off · 1 with a delivery receipt" && b.count === 0 && b.unit === "handed off", { a, b }]
  })
  await t("D3 NEGATIVE · the catalog opens By status when no piece has a topic (it opened on one bucket, \"No topic (7)\"), By topic when any has one, and keeps a view the person chose", () => {
    const view = need(seamC, "catalogView", "contentCommandCenterProofSeam")
    return [view(null, [{ topics: [] }, { topics: [] }]) === "status" && view(null, [{ topics: [] }, { topics: ["Spring market"] }]) === "topic" && view("topic", [{ topics: [] }]) === "topic", "views"]
  })
  await t("D4 NEGATIVE · a card with no picture draws NO tile (it drew a pale box holding a type word); a card with a poster draws it, captioned", () => {
    const Tile = need(seamC, "MediaTile", "contentCommandCenterProofSeam"), cap = need(seamC, "mediaCaption", "contentCommandCenterProofSeam")
    const none = Tile({ r: { media: { kind: "newsletter", state: "none", href: null, poster: null } } })
    const pdf = render(h(Tile, { r: { media: { kind: "pdf", state: "ready", href: "/d/1", poster: "/d/1/poster.png" } } }))
    return [none === null && /<img[^>]*src="\/d\/1\/poster.png"/.test(pdf) && /Printable PDF/.test(pdf) && cap({ media: { kind: "newsletter", state: "none" } }) === null, pdf.slice(0, 160)]
  })
  const seamP = PDF?.artifactPdfStudioProofSeam ?? { __err: PDF?.__err ?? "artifactPdfStudioProofSeam absent" }
  // Round QZ (lane FR-B): the rule MOVED on reviewer S2's next reading — date-first cut the address at 390 ("built Nov 1, 2026 · 6 slides
  // · 120 Marsh Haw…"), the one fact that says which presentation it is. The option now names the home first (its street — the city is
  // the same on every deck of one listing), then the build date that tells two decks of one home apart, then the count; and the chosen
  // presentation is written out in full under the select, where it wraps, so nothing is lost at any width.
  await t("D5 NEGATIVE · a stored presentation names its HOME first (the street), then the build date that tells two decks apart, then the slide count — and the chosen one is written out in full under the select", () => {
    const p = { address: "120 Marsh Hawk Lane, Port Wren, FL", builtAt: "2026-12-01T10:00:00Z", slides: 6 }
    const label = need(seamP, "presentationOptionLabel", "artifactPdfStudioProofSeam")(p)
    const full = need(seamP, "presentationChosenLine", "artifactPdfStudioProofSeam")(p)
    const wired = /data-presentation-chosen>\{presentationChosenLine\(chosen\)\}/.test(code(PDF_STUDIO))
    return [label === "120 Marsh Hawk Lane · built Dec 1, 2026 · 6 slides" && full === "120 Marsh Hawk Lane, Port Wren, FL — 6 slides, built Dec 1, 2026" && wired, { label, full, wired }]
  })
  await t("D6 NEGATIVE · the book's Create is there and says why it is off: no book → why, a book not approved → \"Approve every chapter first.\", ready → nothing; the empty shelf names the OPEN tab's next step (the book tab said \"choose a copy\")", () => {
    const why = need(seamP, "bookCreateBlocker", "artifactPdfStudioProofSeam"), shelf = need(seamP, "emptyShelfLine", "artifactPdfStudioProofSeam")
    const c = code(PDF_STUDIO)
    const ok = !!why([], null) && why(["b"], null) === "Choose a book first." && why(["b"], { ready: false }) === "Approve every chapter first." && why(["b"], { ready: true }) === null
      && !/choose a copy/.test(shelf("book")) && shelf("listing_deck") === "No PDFs made yet — choose a copy and press Create."
      && /disabled=\{busy \|\| !book\?\.ready\} aria-describedby=\{bookCreateBlocker\(/.test(c)
    return [ok, shelf("book")]
  })
  await t("D7 NEGATIVE · (source, stripped) the Create panel sits UNDER the Catalog heading (passed into the command center as createPanel) and opens CLOSED (no kind chosen); one mount", () => {
    const cl = code(CLIENT), pdf = code(PDF_STUDIO), cc = code(CCC)
    const ok = /<ContentCommandCenter [^>]*createPanel=\{<ArtifactPdfStudio \/>\}/.test(cl) && (cl.match(/<ArtifactPdfStudio\b/g) ?? []).length === 1
      && /useState<Kind \| null>\(null\)/.test(pdf) && /\{createPanel\}/.test(cc) && /role="tablist" aria-label="What to create"/.test(pdf)
    return [ok, { mounts: (cl.match(/<ArtifactPdfStudio\b/g) ?? []).length }]
  })
  await t("D8 NEGATIVE · (source, stripped) Calculators is the studio's own tab — mounted there and nowhere on the Command tab", () => {
    const cl = code(CLIENT)
    const calcTab = /<TabsContent value="calculators"[^>]*>\s*\{activeTab === "calculators" && <CalculatorStudio \/>\}/.test(cl)
    const cmd = cl.slice(cl.indexOf('<TabsContent value="command"'), cl.indexOf("</TabsContent>", cl.indexOf('<TabsContent value="command"')))
    return [calcTab && (cl.match(/<CalculatorStudio\b/g) ?? []).length === 1 && !/<CalculatorStudio\b/.test(cmd), { calcTab }]
  })
  await t("D9 NEGATIVE · (source, stripped) the calculator's optional fields: the legend says a tick SHOWS the field, and a ticked box is a field NOT in the hidden list", () => {
    const c = code(CALC)
    return [/<legend[^>]*>Show these optional fields to visitors<\/legend>/.test(c) && /checked=\{!hidden\.includes\(f\.key\)\}/.test(c) && !/Hide optional fields/.test(c), "legend"]
  })

  section("E · the listing presentation — a titled cover, a next step")
  const pres = (o: any = {}) => ({
    id: "p-1", propertyAddress: "12 Pier Road, Seaview, FL", state: "FL", appointmentAt: null, builtAt: "2026-12-01T10:00:00Z",
    cmaSnapshot: { low: 600000, mid: 650000, high: 700000, confidence: 0.7, narrative: "" }, netSheet: [], marketingPlan: null,
    slideDeck: [{ title: "Pricing Your Home", layout: "title", content: { propertyAddress: "12 Pier Road, Seaview, FL", subtitle: "Strategy, marketing and your net" } }, { title: "Next steps", layout: "next-steps", content: { steps: [] } }],
    packetDocumentId: null, status: "built", agentName: "Rowan Pike", brokerageName: "Tidewater Lane Realty", presentationType: "listing", sellerShareUrl: null, sellerShareNote: null, brandColor: "#123d5a", brandLogoUrl: null, ...o,
  })
  const viewer = (o: any = {}) => PV?.default ? render(h(PV.default, { presentation: pres(o) })) : `absent: ${PV?.__err ?? "no default export"}`
  await t("E1 NEGATIVE · the cover fills the 16:9 slide in the brokerage's own color, with its initials when no logo is on file, the title, the address and who prepared it", () => {
    const html = viewer()
    const card = /<div[^>]*data-slide-card[^>]*>|<div[^>]*class="[^"]*"[^>]*style="[^"]*"[^>]*data-slide-card[^>]*>/.exec(html)?.[0] ?? ""
    const ok = /data-title-cover/.test(html) && /background:#123d5a/.test(html) && /aspect-video/.test(card + html) && />TL<\/span>/.test(html)
      && /Pricing Your Home/.test(html) && /12 Pier Road, Seaview, FL/.test(html) && /Prepared by Rowan Pike · Tidewater Lane Realty/.test(html)
    return [ok, html.slice(html.indexOf("data-slide-card") - 200, html.indexOf("data-slide-card") + 400)]
  })
  await t("E2 NEGATIVE · a logo on file draws the logo (no initials); no brokerage name draws no tile at all (never the product's letter); no color on file reads in the neutral, not an invented color", () => {
    const logo = viewer({ brandLogoUrl: "https://store.fixture.test/a/logo.png" }), anon = viewer({ brokerageName: null, brandColor: null })
    return [/<img[^>]*src="https:\/\/store\.fixture\.test\/a\/logo\.png"/.test(logo) && !/>TL<\/span>/.test(logo) && /data-title-cover/.test(anon) && !/rounded-full border-2/.test(anon) && !/background:#123d5a/.test(anon), "cover variants"]
  })
  await t("E3 NEGATIVE · (source, stripped) the cover reads the two rules that already exist — mastheadPalette and brandTileInitials — and defines no third", () => {
    const c = code(VIEWER)
    return [/import \{ mastheadPalette \} from "@\/lib\/kernel\/newsletter\/section-types"/.test(c) && /brandTileInitials\(presentation\.brokerageName, DEFAULT_PRODUCT_BRAND\.name\)/.test(c) && !/function (coverColors|brandInitials)\b/.test(c), "survivors"]
  })
  await t("E4 NEGATIVE · no seller on the presentation: the note says why no link can be sent and names the step that brings one (Book the listing appointment → the calendar), rendered as a link", () => {
    const p = code(PRES_PAGE)
    const html = viewer({ sellerShareNote: "No seller is linked to this presentation, so no private link can be sent.", sellerShareNext: { label: "Book the listing appointment", href: "/dashboard/calendar" } })
    // Round QZ pass 6 (lane TB) moved the source pin: the next step now follows the listing the address names (a home already
    // listed links ITS seller — lib/listing-presentation/presell-policy.ts presentationSellerLinkState), and with NO listing it is
    // still the appointment, in the calendar. The rule is unchanged: why no link, and the step that brings one, as a link.
    const rule = code("lib/listing-presentation/presell-policy.ts")
    return [/presentationSellerLinkState\(facts\)/.test(p) && /next: \{ kind: "href", label: "Book the listing appointment", href: "\/dashboard\/calendar" \}/.test(rule) && !/No seller on record — no private link\./.test(p) && /<a[^>]*href="\/dashboard\/calendar"[^>]*>Book the listing appointment<\/a>/.test(html), "next step"]
  })
  await t("E5 NEGATIVE · (source, stripped) the page reads the brokerage's color and logo with the error READ, and passes only an https logo", () => {
    const p = code(PRES_PAGE)
    return [/\.select\("name, logo_url, primary_color"\)/.test(p) && /const \{ data: b, error: bErr \}/.test(p) && /if \(bErr\)/.test(p) && /\/\^https:\\\/\\\/\/\.test\(b\.logo_url\)/.test(p), "brand read"]
  })

  console.log(`\n  network requests attempted: ${NET.length}${NET.length ? ` (${NET.slice(0, 3).join(", ")})` : ""}`)
  console.log(`\n${passed} passed, ${failed} failed · ${failed ? "WAVE159_FQ2_FAIL" : "WAVE159_FQ2_PASS"}`)
  console.log("BLIND SPOTS: (1) the dialog walk runs on a MODEL page — the same steps as capture.ts keyboardWalk on plain objects, not a browser; the live page's exact leaking node was never identified (it needs the running app), so section A proves the two shapes that reproduce the capture's {stops:60, orderEnded:false} are closed and that Tab is the dialog's own order from ANY start; the integrator's re-capture is the live evidence (expect stops = the dialog's stops, orderEnded true). (2) Section D/E source checks read stripped source, not a clicked page. (3) Visual layout fixes (the tab strip, the folded previews wrapping, the quiet print-check lines, the Grant button) are listed in the lane report with file:line, not asserted here. (4) No database: the presentation page's brokerage read is source-checked, not run.")
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); console.log("WAVE159_FQ2_FAIL"); process.exit(1) })
