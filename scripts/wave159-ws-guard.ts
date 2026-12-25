#!/usr/bin/env tsx
/**
 * scripts/wave159-ws-guard.ts (npm run test:wave159-ws) — WAVE 159 · ROUND QZ · SCREEN PASS 9 · FIX LANE WS: the app shell
 * (top bar, rail, header icons, office notice, settings strip), judged on the "(shell)" findings of the independent review
 * (scores-p9, slices W2f and W1e) that page lanes kept handing on as CROSS-LANE.
 *
 * WHAT IT PROVES, by driving the shell's own modules (never a copy of them):
 *   A. THE COMMAND CENTER ON ITS OWN PAGE — while the badge route has not answered (or failed), the menu keeps the Command
 *      Center item on the Command Center itself, so the rail marks where the person is and the header's "What needs you"
 *      (whose target is that item) is not drawn on the page it names; off that page fail-closed holds, and a refusal drops it
 *      everywhere (POSITIVE CONTROL). The shell hands the path to the filter. On a denial the rail's current Command Center
 *      item steps aside (compiled rule).
 *   B. THE OFFICE NOTICE — plain words ("your access", "the brokerage owner"; no "recorded access", no "tenant owner"), one
 *      reason in the sentence that says what the person sees, and one "Offices and access" link per screen: the banner leaves
 *      its link out while the page itself shows a visible link to the same page (the rail's SH9 rule, the same hook).
 *   C. THE TOP BAR — every icon-only control names itself on keyboard focus and on hover (data-tip + the one tip rule,
 *      compiled), the words of its accessible name; Decisions and Inbox are reachable below 640px (in the panel the help
 *      button opens, which says so in its name) and drawn once at every width; below 640px that panel spans the bar.
 *   D. THE SETTINGS STRIP — a visible scroll cue on the edge past which sections lie.
 *   E. THE CHAIN — `npm run guard` runs this guard once.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-ws-guard.ts
 * Red at base:  W159WS_ROOT=<an export of 57f406ff2 with node_modules linked> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-ws-guard.ts
 * Last lines:   N passed, M failed · WAVE159_WS_PASS | WAVE159_WS_FAIL · BLIND SPOTS
 * Writes nothing. Source scans read stripped source (scripts/strip-comments.ts) — a tombstone is not a call site.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159WS_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── seams: modules load from ROOT; Next-only specifiers stubbed; server actions stubbed; the header's search box inert ──────
const G = globalThis as any
G.__WS = { React: null as any, pathname: "/" }
const S = "globalThis.__WS"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": `export const usePathname = () => ${S}.pathname; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }`,
  "@/lib/supabase/client": `export function createClient() { return { auth: { async getSession() { return { data: { session: null } } }, async getUser() { return { data: { user: null } } }, onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } } } } } }`,
}
/** The header's search box needs the live session; it is an inert box here (its placement is the qu0 guard's). */
const GLOBAL_SEARCH_STUB = `export function GlobalSearch() { const R = ${S}.React; return R.createElement('div', { 'data-global-search': '' }, 'Search') }`
function actionStub(file: string | URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, allowed: false, error: "guard stub" })`).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const alias = (spec: string): string => {
  const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
  return a ? pathToFileURL(a).href : realUrl(spec.slice(2))
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (spec === "./global-search" && /components\/layout\/header\.tsx$/.test(ctx?.parentURL ?? "")) return { url: dataUrl(GLOBAL_SEARCH_STUB), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const quiet = async <T,>(f: () => T | Promise<T>): Promise<T> => { const e = console.error; console.error = () => {}; try { return await f() } finally { console.error = e } }

// ── a small HTML walker over react-dom/server markup: each element with its ancestors' classes ───────────────────────────────
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr", "path", "circle", "line", "rect", "polyline", "polygon", "ellipse"])
interface El { tag: string; attrs: string; start: number; end: number; inner: string; chain: string[][] }
function elements(html: string): El[] {
  const out: El[] = []
  const stack: Array<{ tag: string; attrs: string; start: number; innerStart: number; classes: string[] }> = []
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*?)(\/?)>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) {
    const [all, close, tagRaw, attrs, selfClose] = m
    const tag = tagRaw.toLowerCase()
    if (close) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag !== tag) continue
        const open = stack[i]
        out.push({ tag, attrs: open.attrs, start: open.start, end: m.index + all.length, inner: html.slice(open.innerStart, m.index), chain: [...stack.slice(0, i + 1).map((s) => s.classes)] })
        stack.length = i
        break
      }
    } else if (!selfClose && !VOID.has(tag)) {
      stack.push({ tag, attrs, start: m.index, innerStart: m.index + all.length, classes: (/\bclass="([^"]*)"/.exec(attrs)?.[1] ?? "").split(/\s+/).filter(Boolean) })
    }
  }
  return out.sort((a, b) => a.start - b.start)
}
const attr = (el: El, name: string): string | null => { const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(el.attrs); return m ? m[1].replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"') : null }
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim()
const classTokens = (attrs: string) => (/(?:^|\s)class="([^"]*)"/.exec(attrs)?.[1] ?? "").split(/\s+/).filter(Boolean)
/** The markup without every <span> (nested spans included) whose attributes match — a balanced walk, not a regex over the body. */
function dropSpans(html: string, drop: (attrs: string) => boolean): string {
  let out = "", i = 0
  const open = /<span\b([^>]*)>/g, any = /<span\b[^>]*>|<\/span>/g
  for (;;) {
    open.lastIndex = i
    const m = open.exec(html)
    if (!m) return out + html.slice(i)
    if (!drop(m[1])) { out += html.slice(i, m.index + m[0].length); i = m.index + m[0].length; continue }
    out += `${html.slice(i, m.index)} `
    let depth = 1, j = m.index + m[0].length, n: RegExpExecArray | null
    any.lastIndex = j
    while (depth > 0 && (n = any.exec(html))) { depth += n[0] === "</span>" ? -1 : 1; j = n.index + n[0].length }
    i = j
  }
}
const noSvg = (inner: string) => inner.replace(/<svg[\s\S]*?<\/svg>/g, " ")
const noIcons = (inner: string) => dropSpans(noSvg(inner), (a) => /(?:^|\s)aria-hidden="true"/.test(a))
/** What a sighted person reads on the control: its markup without screen-reader-only text and without icons. */
const shown = (inner: string) => text(dropSpans(noSvg(inner), (a) => classTokens(a).includes("sr-only")))
type Width = "below" | "wide"
/** Its accessible name at a width: aria-label, else its text with screen-reader-only text, without what that width hides
 *  (below 640px a span with a bare `hidden`; from 640px a span with `sm:hidden`) and without aria-hidden marks. */
const nameAt = (el: El, at: Width) => attr(el, "aria-label") ?? text(dropSpans(noIcons(el.inner), (a) => classTokens(a).includes(at === "below" ? "hidden" : "sm:hidden")))
/** The words its tip draws at a width: data-tip, and from 640px data-tip-sm where the control names itself differently there. */
const tipAt = (el: El, at: Width) => (at === "wide" ? attr(el, "data-tip-sm") ?? attr(el, "data-tip") : attr(el, "data-tip"))
/** VISIBILITY by class tokens along the ancestor chain. Below 640px a bare `hidden` hides; from 640px `sm:hidden` hides, and a
 *  bare `hidden` hides unless the same element is shown again at sm (sm:block / sm:inline-flex / …). */
const SHOWN_AT_SM = /^sm:(block|inline|inline-block|flex|inline-flex|grid|inline-grid|table|contents)$/
const hiddenBelowSm = (chain: string[][]) => chain.some((cls) => cls.includes("hidden"))
const hiddenFromSm = (chain: string[][]) => chain.some((cls) => cls.includes("sm:hidden") || (cls.includes("hidden") && !cls.some((c) => SHOWN_AT_SM.test(c))))
const visibleAt = (el: El, at: Width) => (at === "below" ? !hiddenBelowSm(el.chain) : !hiddenFromSm(el.chain))
/** CSS.escape (CSSOM), as Tailwind escapes a candidate into its class selector. */
function cssEscape(s: string): string {
  let out = ""
  for (let i = 0; i < s.length; i++) {
    const ch = s[i], c = s.charCodeAt(i)
    if ((c >= 1 && c <= 31) || c === 127 || (i === 0 && c >= 48 && c <= 57) || (i === 1 && c >= 48 && c <= 57 && s.charCodeAt(0) === 45)) out += `\\${c.toString(16)} `
    else if (c >= 128 || c === 45 || c === 95 || (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)) out += ch
    else out += `\\${ch}`
  }
  return out
}
/** The compiled rule of ONE candidate: the text from the end of the previous rule to the end of the balanced block that follows
 *  the candidate's own class selector ("" when the sheet holds no such selector) — never the rest of the sheet. */
function ruleIn(sheet: string, candidate: string): string {
  const sel = `.${cssEscape(candidate)}`
  let at = -1
  for (let i = sheet.indexOf(sel); i >= 0; i = sheet.indexOf(sel, i + 1)) { const next = sheet[i + sel.length] ?? ""; if (!/[\w-]/.test(next) && next !== "\\") { at = i; break } }
  if (at < 0) return ""
  const open = sheet.indexOf("{", at)
  if (open < 0) return ""
  let depth = 0, end = open
  for (; end < sheet.length; end++) { if (sheet[end] === "{") depth++; else if (sheet[end] === "}" && --depth === 0) break }
  const prev = Math.max(sheet.lastIndexOf("}", at), sheet.lastIndexOf("{", at), 0)
  return sheet.slice(prev + 1, end + 1).replace(/\s+/g, " ")
}

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__WS.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }

  // The compiled stylesheet, from the app's own app/globals.css and the installed Tailwind (the build's compiler); each candidate's
  // rule is read by its own selector (ruleIn), so nothing else in the sheet can answer for it.
  const HIDE = "[body:has([data-role-gate])_&]:hidden"
  const TIP_TOKENS = ["after:content-[attr(data-tip)]", "focus-visible:after:block", "hover:after:block"]
  const OPEN_TOKEN = "aria-expanded:after:hidden!"
  let sheet = ""
  try {
    const tw: any = await import("@tailwindcss/node")
    const c = await tw.compile(readFileSync(join(ROOT, "app/globals.css"), "utf8"), { base: join(ROOT, "app"), onDependency: () => {} })
    sheet = c.build([HIDE, ...TIP_TOKENS, OPEN_TOKEN, "sm:after:content-[attr(data-tip-sm)]", "flex"])
  } catch (e) { sheet = `COMPILE FAILED ${String((e as Error)?.message ?? e).slice(0, 200)}` }
  check("POSITIVE CONTROL: the rule reader finds a plain utility's own rule in the compiled sheet and nothing for a class the sheet lacks",
    /display: flex/.test(ruleIn(sheet, "flex")) && ruleIn(sheet, "no-such-utility-ws") === "" && ruleIn(".a\\:b { x: 1 } .flex { display: flex; }", "flex") === " .flex { display: flex; }", sheet.slice(0, 200))

  const CC = "/dashboard/admin/command-center"
  const NAV = await load("app/config/navigation-config.ts")
  const hasCC = (nav: any) => JSON.stringify([nav?.sidebarItems, nav?.topNavItems, nav?.mobileBottomNav, nav?.commandPaletteItems]).includes('"id":"command-center"')

  // ═══ A ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · the Command Center on its own page: the current item stays, \"What needs you\" is not drawn on the page it names")
  if (fn(NAV, "withoutRefusedCommandCenter") && fn(NAV, "getNavigationForRole") && fn(NAV, "shellPageContext")) {
    const broker = NAV.getNavigationForRole(["broker"])
    const ctxOn = (nav: any) => NAV.shellPageContext(CC, nav.sidebarItems, ["broker"], null)
    check("A POSITIVE CONTROL: the broker's menu as configured lists the Command Center, and on that page with the item present the header draws no primary (the rule that misses)",
      hasCC(broker) && ctxOn(broker).primary === null, ctxOn(broker).primary)
    const pending = NAV.withoutRefusedCommandCenter(broker, undefined, CC), failedRoute = NAV.withoutRefusedCommandCenter(broker, null, CC)
    check("A1 NEGATIVE (red at base: the item was dropped while the badge route had not answered, so the header's target fell back to the dashboard and \"What needs you\" rendered on the Command Center) — on the Command Center, pending or failed, the menu keeps exactly its own item and the header offers no primary",
      hasCC(pending) && hasCC(failedRoute) && JSON.stringify(pending) === JSON.stringify(broker) && ctxOn(pending).primary === null && ctxOn(failedRoute).primary === null,
      { pendingKeeps: hasCC(pending), failedKeeps: hasCC(failedRoute), primaryPending: ctxOn(pending).primary, primaryFailed: ctxOn(failedRoute).primary })
    const offPending = NAV.withoutRefusedCommandCenter(broker, undefined, "/dashboard/brokerage"), offFailed = NAV.withoutRefusedCommandCenter(broker, null, "/dashboard/contacts")
    const refusedHere = NAV.withoutRefusedCommandCenter(broker, false, CC), admitted = NAV.withoutRefusedCommandCenter(broker, true, CC)
    const offPage = NAV.shellPageContext("/dashboard/brokerage", broker.sidebarItems, ["broker"], null)
    check("A1 POSITIVE CONTROL: fail closed holds everywhere else — off the Command Center a pending or failed verdict drops the item, a refusal drops it on its own page too, an admission keeps the menu as it is, and off the page \"What needs you\" leads to the Command Center",
      !hasCC(offPending) && !hasCC(offFailed) && !hasCC(refusedHere) && admitted === broker && offPage.primary?.label === "What needs you" && offPage.primary?.href === CC,
      { offPending: hasCC(offPending), offFailed: hasCC(offFailed), refusedHere: hasCC(refusedHere), primary: offPage.primary })
  } else check("A1 the shell's menu rules load", false, absent(`navigation-config ${NAV.__err ?? ""}`))
  const shell = code("app/components/layout/app-shell.tsx")
  check("A2 NEGATIVE (red at base: the verdict alone) — the shell hands the filter the path it is on, with the same verdict and the same scoped menu",
    /const navigation = withoutRefusedCommandCenter\(\s*scopedNavigation\s*,\s*badgeCounts\?\.command_center\s*,\s*pathname\s*\)/.test(shell), shell.match(/const navigation = withoutRefusedCommandCenter\([^)]*\)/)?.[0])
  const SB = await load("app/components/layout/sidebar.tsx")
  /** The innermost <li> holding the rail's Command Center link, and whether that link is the current page. */
  const ccRow = (html: string) => {
    const els = elements(html)
    const a = els.find((e) => e.tag === "a" && attr(e, "href") === CC)
    if (!a) return null
    const li = els.filter((e) => e.tag === "li" && e.start < a.start && e.end >= a.end).sort((x, y) => y.start - x.start)[0]
    return li ? { classes: (attr(li, "class") ?? "").split(/\s+/), current: attr(a, "aria-current") === "page" } : null
  }
  check("A3 POSITIVE CONTROL: the row finder reads a specimen row's class and current state", (() => { const r = ccRow(`<ul><li class="x ${HIDE}"><div><a aria-current="page" href="${CC}">AI Command Center</a></div></li></ul>`); return !!r && r.current && r.classes.includes(HIDE) })())
  if (fn(SB, "Sidebar") && fn(NAV, "getNavigationForRole")) {
    const broker = NAV.getNavigationForRole(["broker"])
    const rail = (pathname: string) => { G.__WS.pathname = pathname; return render(h(SB.Sidebar, { navigation: broker, userContext: { roles: ["broker"], firstName: "Dana", lastName: "Whitfield" }, badgeCounts: {} })) }
    const here = ccRow(rail(CC)), elsewhere = ccRow(rail("/dashboard/brokerage"))
    const compiled = ruleIn(sheet, HIDE)
    check("A3 NEGATIVE (red at base: the current Command Center row had no such rule, so a pending verdict would leave it highlighted above a denial) — on its own page the rail's current Command Center row steps aside on a denial, by a rule the build compiles to body:has([data-role-gate]) … { display: none }",
      !!here && here.current && here.classes.includes(HIDE) && /body:has\(\[data-role-gate\]\)/.test(compiled) && /display: none/.test(compiled), { here, compiled: compiled.slice(0, 220) })
    check("A3 POSITIVE CONTROL: on any other page the Command Center row is a door and carries no such rule (a denial of another page never hides it)",
      !!elsewhere && !elsewhere.current && !elsewhere.classes.includes(HIDE), elsewhere)
  } else check("A3 the rail renders", false, absent(`Sidebar ${SB.__err ?? ""}`))

  // ═══ B ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · the office notice: plain words, one reason, one \"Offices and access\" link per screen")
  const JARGON = /recorded access|is recorded for you|tenant owner/i
  check("B POSITIVE CONTROL: the jargon finder recognises the round-QZ words and passes the plain ones",
    JARGON.test("the office your recorded access covers") && JARGON.test("The tenant owner grants all-office access in Settings → Offices.") && JARGON.test("no office access is recorded for you") && !JARGON.test("The brokerage owner can give you office access in Settings → Offices."))
  /** Reason clauses in the sentence that says what the person sees (the first sentence): a dash, ", so", "because". */
  const reasons = (notice: string) => { const first = notice.split(/(?<=\.)\s+(?=[A-Z])/)[0] ?? ""; return (first.match(/ — |, so |\bbecause\b/g) ?? []).length }
  check("B POSITIVE CONTROL: the reason counter counts two in the round-QZ \"own\" sentence and one in a sentence with one reason",
    reasons("No office or all-office access is recorded for you, so you are seeing your own work only — other offices are not empty, they are outside your access. The tenant owner grants all-office access in Settings → Offices.") === 2 && reasons("You are seeing one office — the office your access covers, not the whole brokerage. Next sentence — not counted.") === 1)
  if (fn(NAV, "scopeNavigation") && fn(NAV, "getNavigationForRole")) {
    const adminNav = NAV.getNavigationForRole(["admin"])
    const scopes = [
      { kind: "offices", narrowed: true, officeCount: 1 }, { kind: "offices", narrowed: true, officeCount: 2 },
      { kind: "teams", narrowed: true }, { kind: "own", narrowed: true }, { kind: "unknown", narrowed: true },
    ]
    const notices = scopes.map((s) => ({ kind: `${s.kind}${s.officeCount ? `:${s.officeCount}` : ""}`, notice: NAV.scopeNavigation(adminNav, s).notice as string | null }))
    const chipWords = fn(NAV, "navScopeChip") ? [NAV.navScopeChip({ kind: "offices", narrowed: true, officeCount: 1 }, ["broker"], { scope: "Harbor" })?.detail, NAV.navScopeChip({ kind: "offices", narrowed: true, officeCount: 2 }, ["broker"])?.detail, NAV.navScopeChip({ kind: "own", narrowed: true }, ["broker"])?.detail] : []
    check("B1 NEGATIVE (red at base: \"your recorded access covers\", \"no office access is recorded for you\", \"The tenant owner grants…\") — every office notice says \"your access\" and names the brokerage owner; neither the notices nor the scope chip's words say \"recorded access\" or \"tenant owner\"",
      notices.every((n) => typeof n.notice === "string" && !JARGON.test(n.notice) && /\byour access\b/i.test(n.notice) && /\bbrokerage owner\b/.test(n.notice)) && chipWords.length === 3 && chipWords.every((w) => typeof w === "string" && !JARGON.test(w)),
      { notices, chipWords })
    check("B2 NEGATIVE (red at base: the \"own\" sentence gave two reasons — \"so you are seeing…\" and \"— other offices are not empty…\") — the sentence that says what the person sees gives ONE reason, in every notice",
      notices.every((n) => typeof n.notice === "string" && reasons(n.notice) === 1), notices.map((n) => ({ kind: n.kind, reasons: n.notice ? reasons(n.notice) : null })))
  } else check("B1/B2 the notices load", false, absent(`scopeNavigation ${NAV.__err ?? ""}`))
  /** The one-link rule, read from the shell: the banner's own link is drawn only while the page shows no visible link to the
   *  same page, read by the rail's hook (usePageLinkPaths — visible anchors in #main-content). */
  const oneLink = (src: string): boolean => {
    const flag = /const (\w+) = usePageLinkPaths\(pathname\)\.has\(OFFICE_ACCESS_HREF\)/.exec(src)?.[1]
    if (!flag) return false
    const gate = src.indexOf(`{!${flag} && (`), link = src.indexOf("<a href={OFFICE_ACCESS_HREF}")
    return /import \{[^}]*\busePageLinkPaths\b[^}]*\} from '\.\/sidebar'/.test(src) && gate > 0 && link > gate && (src.match(/<a href=\{OFFICE_ACCESS_HREF\}/g) ?? []).length === 1
  }
  const ROUND_QZ_BANNER = `import { Sidebar } from './sidebar'\n{scopeNotice && (\n<p role="status" data-testid="office-scope-notice">\n{scopeNotice}{' '}\n<a href={OFFICE_ACCESS_HREF} className="x">\nOffices and access\n</a>\n</p>\n)}`
  const WELL_FORMED = `import { Sidebar, usePageLinkPaths } from './sidebar'\nconst onPage = usePageLinkPaths(pathname).has(OFFICE_ACCESS_HREF)\n{notice}\n{!onPage && (\n<>\n{' '}\n<a href={OFFICE_ACCESS_HREF} className="x">Offices and access</a>\n</>\n)}`
  check("B3 POSITIVE CONTROL: the one-link finder refuses the round-QZ banner (its link drawn always) and accepts a banner gated on the page's own visible link",
    !oneLink(ROUND_QZ_BANNER) && oneLink(WELL_FORMED))
  const sbSrc = code("app/components/layout/sidebar.tsx")
  check("B3 NEGATIVE (red at base: the banner's link beside the page's own — two \"Offices and access\" on the office broker's Command Center) — the shell's notice draws its link only while the page shows none, read by the rail's own hook (exported, still the rail's: SH9), which reads only visible links in #main-content",
    oneLink(shell) && /export function usePageLinkPaths\(/.test(sbSrc) && /sidebarItemsShownOnPage\(items, usePageLinkPaths\(pathname\), activeHref\)/.test(sbSrc) && /getElementById\('main-content'\)/.test(sbSrc) && /getClientRects\(\)\.length === 0/.test(sbSrc) && /data-testid="office-scope-notice"/.test(shell))

  // ═══ C ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · the top bar: every icon control names itself on keyboard focus; Decisions and Inbox reachable at 360/390")
  const HDR = await load("app/components/layout/header.tsx")
  const SC = await load("app/components/layout/shell-context.tsx")
  let header = ""
  if (fn(HDR, "Header") && fn(SC, "ShellProvider") && fn(NAV, "getNavigationForRole")) {
    G.__WS.pathname = "/dashboard/brokerage"
    header = await quiet(() => render(h(SC.ShellProvider, null, h(HDR.Header, {
      navigation: NAV.getNavigationForRole(["broker"]),
      userContext: { id: "u-broker", email: "dana@larkhaven.example.test", roles: ["broker"], firstName: "Dana", lastName: "Whitfield" },
      badgeCounts: { pending_approvals: 3 }, scope: { kind: "tenant", narrowed: false }, scopeName: null, tenantName: "Larkhaven Realty Group", voiceLauncher: true,
    }))))
  }
  check("C POSITIVE CONTROL: the real header renders (with the real account menu and bell; only the search box is inert)", /<header\b/.test(header) && !/^THREW/.test(header), header.slice(0, 300))
  const inHeader = elements(header).filter((e) => ["button", "summary", "a"].includes(e.tag))
  const iconOnly = inHeader.filter((e) => /^[\d+\s]*$/.test(shown(e.inner)))
  const WIDTHS: Width[] = ["below", "wide"]
  const iconNames = iconOnly.map((e) => WIDTHS.filter((w) => visibleAt(e, w)).map((w) => nameAt(e, w)).join(" / "))
  check("C1 POSITIVE CONTROL: the icon-control finder sees the bar's icon-only controls — menu, search, help, Decisions (icon and count), assistant, inbox, bell, account",
    iconOnly.length >= 8 && ["navigation", "search", "help", "decisions", "assistant", "inbox", "notifications", "account"].every((w) => iconNames.some((n) => n.toLowerCase().includes(w))), iconNames)
  /** At each width the control is drawn: a tip, the words of its accessible name there, and the one tip rule on the control. */
  const tipFaults = (e: El): string[] => {
    const cls = (attr(e, "class") ?? "").split(/\s+/)
    const faults: string[] = []
    if (!TIP_TOKENS.every((t) => cls.includes(t))) faults.push("no tip rule")
    if (attr(e, "data-tip-sm") && !cls.includes("sm:after:content-[attr(data-tip-sm)]")) faults.push("data-tip-sm never drawn")
    for (const w of WIDTHS.filter((x) => visibleAt(e, x))) {
      const tip = (tipAt(e, w) ?? "").toLowerCase(), name = nameAt(e, w).toLowerCase()
      if (!tip || !name || !(name.includes(tip) || tip.includes(name))) faults.push(`${w}: tip "${tip}" vs name "${name}"`)
    }
    return faults
  }
  check("C1 POSITIVE CONTROL: the tip judge faults a control named only for screen readers (the round-QZ button) and passes one whose tip is its name",
    tipFaults(elements(`<button class="h-10 w-10" aria-label="Open inbox" title="Inbox (U)"><svg></svg></button>`)[0]).length > 0
      && tipFaults(elements(`<button class="${TIP_TOKENS.join(" ")}" aria-label="Open inbox" data-tip="Open inbox · press U"><svg></svg></button>`)[0]).length === 0)
  const untipped = iconOnly.map((e) => ({ name: nameAt(e, visibleAt(e, "below") ? "below" : "wide"), faults: tipFaults(e) })).filter((x) => x.faults.length > 0)
  check("C1 NEGATIVE (red at base: the icons named themselves to screen readers only — a sighted keyboard user saw no label, the review at 390: \"the header icons are unlabeled\") — every icon-only control in the bar carries its name in data-tip, the words of its accessible name at every width it is drawn, and the tip rule that draws it on keyboard focus and on hover",
    iconOnly.length >= 8 && untipped.length === 0, untipped)
  const fab = code("app/components/layout/floating-voice-fab.tsx")
  const fabButton = /<button\b[\s\S]*?<\/button>/.exec(fab)?.[0] ?? ""
  check("C1 NEGATIVE (red at base) — the header's mic, which renders only once its access resolves (so react-dom/server never draws it), carries the same tip: data-tip from its accessible name and the one tip rule (source)",
    /data-tip=\{name\}/.test(fabButton) && /aria-label=\{name\}/.test(fabButton) && /\$\{shellTip\(\)\}/.test(fabButton) && !/\btitle=/.test(fabButton), fabButton.slice(0, 500))
  // The tip rule, compiled: shown on keyboard focus and on hover (where the pointer can hover), its text the data-tip, hidden
  // while the control's own menu is open.
  const sample = iconOnly.find((e) => /\bOpen navigation\b/.test(nameAt(e, "below")))
  const sampleTokens = (sample ? attr(sample, "class") ?? "" : "").split(/\s+/)
  const ruleOf = (t: string) => (sampleTokens.includes(t) ? ruleIn(sheet, t) : "")
  const focus = ruleOf("focus-visible:after:block"), hover = ruleOf("hover:after:block"), content = ruleOf("after:content-[attr(data-tip)]"), open = ruleOf(OPEN_TOKEN)
  check("C2 NEGATIVE (red at base: no such rule on the controls) — the build compiles the tip: ::after shown (display: block) on :focus-visible and on :hover inside @media (hover: hover), its content the control's data-tip, and display: none !important while [aria-expanded=\"true\"]",
    /:focus-visible/.test(focus) && /::after/.test(focus) && /display: block/.test(focus)
      && /:hover/.test(hover) && /@media \(hover: hover\)/.test(hover) && /display: block/.test(hover)
      && /--tw-content: attr\(data-tip\)/.test(content) && /content: var\(--tw-content\)/.test(content)
      && /aria-expanded="true"|aria-expanded=true/.test(open) && /display: none !important/.test(open),
    { focus: focus.slice(0, 200), hover: hover.slice(0, 220), content: content.slice(0, 200), open: open.slice(0, 200) })
  check("C3 POSITIVE CONTROL: the visibility finder reads the bar's classes — \"hidden sm:inline-flex\" is hidden below 640px and shown from it; \"sm:hidden\" the reverse",
    hiddenBelowSm([["hidden", "sm:inline-flex"]]) && !hiddenFromSm([["hidden", "sm:inline-flex"]]) && !hiddenBelowSm([["sm:hidden"]]) && hiddenFromSm([["sm:hidden"]]) && hiddenFromSm([["hidden"]]))
  const all = elements(header)
  const decisionsHref = fn(NAV, "shellPageContext") ? NAV.shellPageContext("/dashboard/brokerage", NAV.getNavigationForRole(["broker"]).sidebarItems, ["broker"], 3).decisions?.href : null
  const decisions = all.filter((e) => e.tag === "a" && !!decisionsHref && attr(e, "href") === decisionsHref)
  const inbox = all.filter((e) => e.tag === "button" && /\binbox\b/i.test(nameAt(e, "below")))
  const summary = all.find((e) => e.tag === "summary")
  const below = (els: El[]) => els.filter((e) => !hiddenBelowSm(e.chain)).length, wide = (els: El[]) => els.filter((e) => !hiddenFromSm(e.chain)).length
  const moreName = summary ? nameAt(summary, "below") : ""
  check("C3 NEGATIVE (red at base: Decisions and Inbox were `hidden sm:inline-flex` with no other door in the bar — absent at 360 and 390) — below 640px each is reachable exactly once (in the panel the help button opens, whose name says so), and from 640px each is drawn exactly once",
    !!decisionsHref && below(decisions) === 1 && wide(decisions) === 1 && below(inbox) === 1 && wide(inbox) === 1 && !!summary && !hiddenBelowSm(summary.chain) && /decisions/i.test(moreName) && /inbox/i.test(moreName),
    { decisionsHref, decisions: [below(decisions), wide(decisions)], inbox: [below(inbox), wide(inbox)], moreName })
  const details = all.find((e) => e.tag === "details")
  const panel = details ? elements(details.inner).find((e) => e.tag === "div") : null
  const panelCls = (panel ? attr(panel, "class") ?? "" : "").split(/\s+/), detailsCls = (details ? attr(details, "class") ?? "" : "").split(/\s+/)
  check("C4 NEGATIVE (red at base: `relative` on the button and `right-0 w-72` on the panel — at 390 the panel ran off the left edge, \"This page\" cut by 25px in the capture's clip report) — below 640px the panel is anchored to the bar's edges (inset-x-*), from 640px to its button",
    panelCls.some((c) => /^inset-x-\d/.test(c)) && panelCls.includes("sm:right-0") && !detailsCls.includes("relative") && detailsCls.includes("sm:relative"), { panelCls, detailsCls })

  // ═══ D ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · the settings strip: a visible scroll cue on the edge past which sections lie")
  const strip = code("app/components/settings/SettingsSidebar.tsx")
  /** The cue finder: an effect that reads both edges from the strip's own scroll box (re-read on scroll and on resize), and a
   *  button drawn on each edge only while sections lie past it, which moves the strip. */
  const hasCue = (src: string) => /scrollLeft \+ \w+\.clientWidth < \w+\.scrollWidth/.test(src) && /scrollLeft > \d/.test(src)
    && /addEventListener\('scroll'/.test(src) && /new ResizeObserver\(/.test(src)
    && /\{\w+\.after && \(\s*<button\b[^>]*data-strip-cue="after"[^>]*onClick=\{\(\) => \w+\(1\)\}/.test(src) && /\{\w+\.before && \(\s*<button\b[^>]*data-strip-cue="before"/.test(src) && /scrollBy\(\{/.test(src)
  check("D POSITIVE CONTROL: the cue finder refuses the round-QZ strip (a fade only) and accepts a strip with both edges' cues",
    !hasCue(`<ul ref={stripRef} className="overflow-x-auto [mask-image:linear-gradient(to_right,black_88%,transparent)]">`) && hasCue(`const read = () => { const before = s.scrollLeft > 4; const after = s.scrollLeft + s.clientWidth < s.scrollWidth - 4 }; s.addEventListener('scroll', read); new ResizeObserver(read); s.scrollBy({ left: 1 })\n{b.before && (\n<button type="button" data-strip-cue="before" onClick={() => go(-1)}>\n)}\n{b.after && (\n<button type="button" data-strip-cue="after" onClick={() => go(1)}>\n)}`))
  check("D1 NEGATIVE (red at base: a fade at the right edge only — the review at 390 read \"A…\" cut at the edge) — while sections lie past an edge the strip draws an arrow there that moves it, re-read on scroll and resize (source; react-dom/server measures nothing)",
    hasCue(strip) && /overflow-x-auto/.test(strip) && /mask-image:linear-gradient\(to_right/.test(strip))

  // ═══ E ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("E · the chain runs this guard once")
  let chain = ""
  try { chain = String(JSON.parse(raw("package.json")).scripts?.guard ?? "") } catch { chain = "" }
  check("E1 NEGATIVE (red at base: absent) — `npm run guard` runs test:wave159-ws exactly once", (chain.match(/npm run test:wave159-ws(?![\w-])/g) ?? []).length === 1)

  console.log(`\n${passed} passed, ${failed} failed${AT_BASE ? `  (judged ${ROOT})` : ""}`)
  console.log(failed === 0 ? "WAVE159_WS_PASS" : "WAVE159_WS_FAIL")
  console.log(`BLIND SPOTS:
  · No browser: the rail and the header render with react-dom/server (effects do not run) and the tip, the denial rule and the
    visibility are read from class tokens and the installed Tailwind's compiled output, never from measured pixels. Whether a tip
    stays on screen at 360 is the alignment the shell picks per control (start / center / end), not measured here.
  · The header's mic renders only after its access resolves, and the settings strip's scroll cue only after it measures itself:
    both are held by stripped source (C1 mic, D1).
  · The banner's one-link rule is held by stripped source (B3): the hook reads the page's visible links after the page renders.
  · The brand and the header at 360 vs 390 are NOT judged here: the code draws the same at both widths and the difference was the
    capture's timing (reported in 159WS.md with the dev-server log lines).`)
  process.exit(failed === 0 ? 0 : 1)
}

void main().catch((e) => { console.log(`CRASH ${String((e as Error)?.stack ?? e).slice(0, 800)}`); console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE159_WS_FAIL"); process.exit(1) })
