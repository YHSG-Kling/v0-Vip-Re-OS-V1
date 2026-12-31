/**
 * scripts/preview/capture.ts — the Playwright driver for the RUNNING-APP screenshots (wave 159, round Z, lane ZP).
 *
 *   npx tsx scripts/preview/capture.ts --tree after --out <dir> [--app http://127.0.0.1:3111] [--backend http://127.0.0.1:54399]
 *        [--only id,id] [--scale 1|2] [--widths 390,1440] [--no-empty]
 *
 * For every page in ./pages.ts it signs in as the page's persona by setting the Supabase SSR auth cookie the fixture
 * backend minted, opens the REAL route on the REAL `next dev`, waits for the network to settle, and records:
 *   HTTP status and final URL · console errors and page errors · failed requests (and ≥400 responses)
 *   text clipping (overflow hidden/clip AND scrollWidth > clientWidth on an element that holds text; ellipsis listed apart)
 *   horizontal page scroll · keyboard reachability of the primary actions with a visible focus ring
 *   dead controls (a button / role=button / a with no href whose React props carry no handler and that submits no form)
 *   — the keyboard walk's starting point, the dead-control walk, the editor-dialog selector and the console text are
 *   ./harness-probes.ts (wave 159 round QZ lane FC, reviewer B), each driven against a specimen by preview-harness-guard P12
 *   the LAYOUT AUDIT (./layout-audit.ts, wave 159 round QZ lane FC): boxes cut by a clipping ancestor, controls and text
 *   past the screen's right edge, overlapping text runs, controls covered by a floating layer, the truncated texts by name,
 *   sideways scroll inside the shell's <main>, and the content height beside the captured height ("truncated at N px")
 * then writes `<out>/<page>@<width>.png` and `<out>/manifest.json`. Each page also renders once as the EMPTY tenant.
 * The label on every image is "running app · fixture backend (not the live database)".
 * NEVER imported by app/ or lib/.
 */

import { ownDevServer, ownRssGb, stopOwnDevServer } from "./own-dev-server"
import { chromium, type Browser, type BrowserContext, type Page } from "playwright"
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { PAGES, SCREEN_LABEL, widthsFor, type PagePlan } from "./pages"
import { PERSONAS } from "./fixtures"
import { sessionCookies } from "./session"
import { scanCanaries } from "./canary"
import { serializeSiteChoices, siteAcknowledgmentVersion, SITE_CHOICES_COOKIE } from "../../lib/kernel/compliance/consent-component"
import { execSync } from "node:child_process"
import { stampLabel, captionFor } from "./stamp"
import { layoutAuditExpression, analyzeLayout, captureHeightVerdict, type LayoutSnapshot, type LayoutFindings } from "./layout-audit"
import { focusStartExpression, controlChainsExpression, deadControlsFrom, EDITOR_DIALOG_SELECTOR, keepFirstLine, type ControlChain } from "./harness-probes"


const argv = process.argv.slice(2)
const arg = (k: string, d: string) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : d)
const APP = arg("app", "http://127.0.0.1:3111")
const BACKEND = arg("backend", "http://127.0.0.1:54399")
const TREE = arg("tree", "after")
const OUT = arg("out", "")
const SCALE = Number(arg("scale", "1"))
const ONLY = arg("only", "").split(",").filter(Boolean)
const BASE_WIDTHS = arg("widths", "390,1440").split(",").map(Number)
const EXTRA_WIDTHS = [360, 768, 1280]
/** the comparison tree needs only the two widths every plan is taken at; the extra widths are the after tree's measurement */
const NO_EXTRA = argv.includes("--no-extra")
const NO_EMPTY = argv.includes("--no-empty")
/** for the memory guard: the app tree and log dir start-dev.sh was given, and the RSS (GB) above which next dev restarts */
const TREE_DIR = arg("tree-dir", "")
const LOG_DIR = arg("log-dir", "")
const RSS_LIMIT_GB = Number(arg("rss-limit", "7"))
/** between widths of a route that is ALREADY compiled the server barely grows (measured: ~10 GB after the compile, flat
 *  across widths); the compile of a NEW route is the spike that OOM-killed it, so only that restarts at --rss-limit */
const SAME_ROUTE_RSS_GB = Number(arg("same-route-rss", "11.5"))
/** keep the shots already in the manifest and capture only what is missing (a long run interrupted, or a policy change) */
const RESUME = argv.includes("--resume")
if (!OUT) { console.error("--out is required"); process.exit(2) }
mkdirSync(OUT, { recursive: true })

/** Did the APP's own server stop answering during this shot? An app-origin request (recorded as `METHOD /path`, the origin
 *  stripped) refused or emptied means `next dev` went down mid-shot (a memory-guard restart): the page can answer 200 and still
 *  be missing what those requests would have drawn. 2026-12-24, pass 6: twelve shots (command-center-owner at five widths,
 *  studio-editor-conflict@1024, which then showed the template picker instead of the merge dialog, ...) carried such refusals
 *  and read as captured. A request to another origin keeps its full URL and is not counted. */
function serverLostDuringShot(failedRequests: readonly string[]): boolean {
  return failedRequests.some((r) => /^[A-Z]+ \/\S* — net::ERR_(CONNECTION_REFUSED|EMPTY_RESPONSE|CONNECTION_RESET)\b/.test(r))
}
// Positive control (CLAUDE.md §2): the detector must see an app-origin refusal and must not count another origin or an HTTP status.
if (!(serverLostDuringShot(["POST /dashboard/admin/command-center — net::ERR_CONNECTION_REFUSED"])
  && serverLostDuringShot(["GET /api/dashboard/badge-counts — net::ERR_EMPTY_RESPONSE"])
  && !serverLostDuringShot(["GET https://cdn.example.com/x.js — net::ERR_CONNECTION_REFUSED"])
  && !serverLostDuringShot(["404 GET /api/x", "GET /x — net::ERR_ABORTED"]))) throw new Error("capture.ts: serverLostDuringShot control failed")

export interface ShotRecord {
  page: string; title: string; tree: string; persona: string | null; variant: "data" | "empty" | "error"; width: number; file: string
  status: number | null; finalUrl: string; redirected: boolean; ms: number
  consoleErrors: string[]; pageErrors: string[]; failedRequests: string[]
  clipped: Array<{ sel: string; text: string; sw: number; cw: number }>; ellipsis: number
  horizontalScroll: { scrollWidth: number; innerWidth: number; offenders: string[] } | null
  /** walk 2 stops at the end of the page's Tab order (the dev overlay, or a wrap to the first stop); a record without `walk`
   *  was taken by the first walk, which counted presses past the end (see generate-doc.ts). */
  keyboard: { stops: number; reached: string[]; missing: string[]; focusVisibleRatio: number; trapped: boolean; skipUsed?: boolean; orderEnded?: boolean; walk?: 2
    /** the walk began at the top of the document (./harness-probes.ts focusStartAtDocumentTop); absent on an older capture */
    startedAtTop?: boolean }
  deadControls: string[]
  headings: string[]
  bodyTextSample: string
  stepNote?: string
  /** canary tokens found: where = "text" (rendered) | "payload" (the HTML/RSC the server sent, rendered or not) */
  canaryHits?: Array<{ token: string; where: "text" | "payload" }>
  canariesChecked?: number
  /** device pixels of caption strip added above the screenshot (stamp.ts); absent on a capture stamped before the strip wrapped */
  labelPx?: number
  // ── wave 159 round QZ (lane FC): the layout audit (./layout-audit.ts). `clipped` and `horizontalScroll` above stay as they
  // were; they were blind to a box cut by an ANCESTOR and to the shell's own sideways scroll inside <main> (the round-QZ
  // manifest said `clipped: []`, `horizontalScroll: null` on screens that visibly clipped). Absent on an older capture.
  clippedByAncestor?: LayoutFindings["clippedByAncestor"]
  pastViewportRight?: LayoutFindings["pastViewportRight"]
  textOverlaps?: LayoutFindings["textOverlaps"]
  occluded?: LayoutFindings["occluded"]
  ellipsisTexts?: LayoutFindings["ellipsisTexts"]
  innerHorizontalScroll?: LayoutFindings["innerHorizontalScroll"]
  layoutCounts?: LayoutFindings["counts"]
  /** the page's content height beside what the screenshot holds: `truncatedAtPx` is set when the image stops short */
  captureHeight?: { contentPx: number; capturedPx: number; truncatedAtPx: number | null }
  /** the app's own server stopped answering during this shot (serverLostDuringShot) — a capture defect, retaken by --resume */
  serverLost?: true
  /** page.screenshot refused or timed out, so `file` names an image that was never written (studio-editor-conflict@1024 and
   *  @1440, pass-8 capture, 2026-12-25: both logged as taken, neither on disk). --resume retakes it; the run log says so. */
  imageMissing?: true
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function backend(path: string, init?: RequestInit) {
  const r = await fetch(`${BACKEND}${path}`, init)
  return r.json()
}

async function newContext(browser: Browser, persona: string | null, width: number): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport: { width, height: width < 800 ? 844 : 900 }, deviceScaleFactor: SCALE, reducedMotion: "reduce", locale: "en-US", timezoneId: "America/New_York" })
  // tsx (esbuild keepNames) wraps named functions in `__name(...)`; the functions handed to page.evaluate carry that call
  // into the page, so the page needs an identity `__name`.
  await ctx.addInitScript({ content: "window.__name = function (f) { return f }" })
  // A visitor who already chose "Necessary only" on the site's own privacy banner (the banner's own serializer and version).
  const consent = serializeSiteChoices({ ackVersion: siteAcknowledgmentVersion(), analytics: false, marketing: false, gpcSeen: false, chosenAtMs: Date.parse("2026-12-01T12:00:00Z") })
  await ctx.addCookies([{ name: SITE_CHOICES_COOKIE, value: consent, domain: new URL(APP).hostname, path: "/", httpOnly: false, secure: false, sameSite: "Lax" as const }])
  if (persona) {
    const session = await backend(`/__preview/session?persona=${persona}`)
    const cookies = sessionCookies(BACKEND, session)
    await ctx.addCookies(cookies.map((c) => ({ name: c.name, value: c.value, domain: new URL(APP).hostname, path: "/", httpOnly: false, secure: false, sameSite: "Lax" as const })))
  }
  return ctx
}

/** In-page measurements (runs in the browser). */
async function measure(page: Page, primary: string[], errors: string[]) {
  const m = await page.evaluate(({ primary }) => {
    const describe = (el: Element) => {
      const id = (el as HTMLElement).id ? `#${(el as HTMLElement).id}` : ""
      const cls = typeof (el as HTMLElement).className === "string" ? "." + (el as HTMLElement).className.trim().split(/\s+/).slice(0, 2).join(".") : ""
      return `${el.tagName.toLowerCase()}${id}${cls}`.slice(0, 80)
    }
    const visible = (el: Element) => {
      const cs = getComputedStyle(el)
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return false
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    }
    const ownText = (el: Element) => Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "").join("").trim()
    const clipped: Array<{ sel: string; text: string; sw: number; cw: number }> = []
    let ellipsis = 0
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      if (!visible(el)) continue
      const cs = getComputedStyle(el)
      const hides = ["hidden", "clip"].includes(cs.overflowX) || ["hidden", "clip"].includes(cs.overflow)
      if (!hides) continue
      const he = el as HTMLElement
      if (he.scrollWidth <= he.clientWidth + 1) continue
      // the visually-hidden pattern (sr-only: 1px box, clip) is deliberate, not clipping
      if (he.clientWidth <= 2 || he.clientHeight <= 2 || cs.clip === "rect(0px, 0px, 0px, 0px)" || /(^|\s)sr-only(\s|$)/.test(String(he.className))) continue
      const text = (ownText(el) || (el.children.length <= 2 ? (el.textContent ?? "").trim() : "")).replace(/\s+/g, " ")
      if (!text) continue
      if (cs.textOverflow === "ellipsis" || cs.webkitLineClamp !== "none" && cs.webkitLineClamp !== "") { ellipsis++; continue }
      if (el.closest("[aria-hidden=true]")) continue
      clipped.push({ sel: describe(el), text: text.slice(0, 80), sw: he.scrollWidth, cw: he.clientWidth })
    }
    const sw = document.documentElement.scrollWidth
    const iw = window.innerWidth
    let horizontalScroll: { scrollWidth: number; innerWidth: number; offenders: string[] } | null = null
    if (sw > iw + 1) {
      const offenders: string[] = []
      for (const el of Array.from(document.querySelectorAll("body *"))) {
        if (!visible(el)) continue
        const r = el.getBoundingClientRect()
        if (r.right > iw + 1 && r.width < sw + 5) {
          let p: Element | null = el.parentElement, inScroller = false
          while (p) { const pcs = getComputedStyle(p); if (["auto", "scroll", "hidden", "clip"].includes(pcs.overflowX)) { inScroller = true; break } p = p.parentElement }
          if (!inScroller) offenders.push(`${describe(el)} → right ${Math.round(r.right)}`)
        }
        if (offenders.length >= 6) break
      }
      horizontalScroll = { scrollWidth: sw, innerWidth: iw, offenders }
    }
    const headings = Array.from(document.querySelectorAll("h1, h2")).filter(visible).map((h) => (h.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 90)).slice(0, 12)
    const bodyTextSample = (document.querySelector("main")?.textContent ?? document.body.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 600)
    void primary
    return { clipped: clipped.slice(0, 25), ellipsis, horizontalScroll, headings, bodyTextSample }
  }, { primary })
  // dead controls: no React handler on the control or (as a delegated onClick) on an ancestor up to DEAD_CONTROL_WALK levels,
  // no href, not a form submit, not disabled (./harness-probes.ts; the round-QZ finder read three levels and called the
  // Print-check rows, clicked through an onClick four levels up, dead). A scan that cannot run says so — never "none dead".
  const chains = await page.evaluate(controlChainsExpression()).then((c) => c as ControlChain[]).catch((e: Error) => { errors.push(`dead-control scan: ${e.message.slice(0, 200)}`); return null })
  return { ...m, dead: chains ? deadControlsFrom(chains).slice(0, 25) : ["(dead-control scan did not run — see pageErrors)"] }
}

async function keyboardWalk(page: Page, primary: string[]) {
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); window.scrollTo(0, 0) })
  await page.mouse.click(1, 1).catch(() => {})
  // The click at (1, 1) lands on the sidebar's brand block at desktop widths, and Chromium starts the next Tab from the box a
  // click landed on — past the shell's "Skip to main content" link (reviewer B, round QZ: the studio's primary action "not
  // reached in 60 stops" because the walk began inside the sidebar). Start from the top of the document, as a fresh page does.
  const startedAtTop = await page.evaluate(focusStartExpression()).then(Boolean).catch(() => false)
  const seen: string[] = []
  let visibleFocus = 0
  let stops = 0
  let trapped = false
  let skipUsed = false
  let orderEnded = false
  let lastKey = ""
  let run = 0
  const MAX = 60
  for (let i = 0; i < MAX; i++) {
    await page.keyboard.press("Tab")
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null
      if (!el || el === document.body) return null
      const cs = getComputedStyle(el)
      const ring = (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== "none")
      const label = (el.getAttribute("aria-label") || el.textContent || (el as HTMLInputElement).placeholder || el.tagName).trim().replace(/\s+/g, " ").slice(0, 60)
      // The key is the ELEMENT, not its label and position: a row of cards at phone width puts several "Open" buttons at one
      // height, and a label+tag+top key read four of them in a row as focus stuck on one. A WeakMap names each element
      // without touching the DOM the screenshot then takes.
      const w = window as unknown as { __zpWalkIds?: WeakMap<Element, number>; __zpWalkNext?: number }
      w.__zpWalkIds ??= new WeakMap()
      if (!w.__zpWalkIds.has(el)) w.__zpWalkIds.set(el, (w.__zpWalkNext = (w.__zpWalkNext ?? 0) + 1))
      return { label, ring: !!ring, fv: el.matches(":focus-visible"), devOverlay: el.tagName === "NEXTJS-PORTAL", key: label + "|" + el.tagName + "|#" + w.__zpWalkIds.get(el) }
    })
    if (!info) continue
    // Past the page's last control, Tab reaches the Next dev overlay (<nextjs-portal>, dev only) and then the document, and
    // round again. The first walk counted those presses — it reported "stuck" (the overlay four times running) and diluted
    // the ring share with an element that draws none. Probes (wave 159, lane ZP) found the two causes of every "stuck" it
    // reported: this overlay, and a date input's segments (handled below). The page's order has ENDED here; so has the walk.
    // Wrapping back to the first stop ends it too.
    if (info.devOverlay) { orderEnded = true; break }
    if (seen.length > 1 && info.key === seen[0]) { orderEnded = true; break }
    // One element, several presses: a date input takes four (month, day, year, picker) and a datetime-local seven, all with
    // the same activeElement. That is ONE stop, not focus stuck; stuck is one element holding focus for eight presses.
    if (info.key === lastKey) { if (++run >= 8) { trapped = true; break } continue }
    lastKey = info.key
    run = 1
    stops++
    // a keyboard user takes the shell's "Skip to main content" link (app-shell.tsx) rather than tabbing through the whole nav
    if (stops === 1 && /skip to (main )?content/i.test(info.label)) { skipUsed = true; if (info.ring && info.fv) visibleFocus++; await page.keyboard.press("Enter"); await page.waitForTimeout(300); continue }
    if (info.ring && info.fv) visibleFocus++
    seen.push(info.key)
  }
  const labels = seen.map((s) => s.split("|")[0])
  const reached = primary.filter((p) => labels.some((l) => l.toLowerCase().includes(p.toLowerCase())))
  const missing = primary.filter((p) => !reached.includes(p))
  return { stops, reached, missing, focusVisibleRatio: stops ? Math.round((visibleFocus / stops) * 100) / 100 : 0, trapped, skipUsed, orderEnded, startedAtTop, walk: 2 as const }
}

/** A second save of the open design, landed on the fixture backend directly (the driver's race injector). Returns the new revision. */
async function raceDesign(edit: (doc: { pages: Array<Record<string, unknown>> }) => void): Promise<number | null> {
  const rows = (await backend("/__preview/rows?table=marketing_assets")) as Array<Record<string, any>>
  const row = rows.filter((r) => r?.metadata?.design?.doc).sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))[0]
  if (!row) return null
  const d = row.metadata.design
  const doc = JSON.parse(JSON.stringify(d.doc))
  edit(doc)
  const revision = Number(d.revision ?? 0) + 1
  await backend("/__preview/mutate", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ table: "marketing_assets", id: row.id, patch: {
      metadata: { ...row.metadata, design: { ...d, doc, revision, saved_at: new Date().toISOString(), saved_by: d.saved_by } },
      variants: { ...(row.variants ?? {}), design: { ...(row.variants?.design ?? {}), revision } },
      updated_at: new Date().toISOString(),
    } }),
  })
  return revision
}

/** Does the full-screen editor (`fixed inset-0`) cover the whole viewport? If not, name the ancestor that became its containing block.
 *  Below 1024 px the editor is its read / review view (`ds-read-title`); EDITOR_DIALOG_SELECTOR finds either. */
async function editorCoverage(page: Page): Promise<string> {
  const r = await page.evaluate((selector) => {
    const ed = document.querySelector(selector) as HTMLElement | null
    if (!ed) return null
    const b = ed.getBoundingClientRect()
    let a = ed.parentElement, why = ""
    while (a && !why) {
      const cs = getComputedStyle(a)
      const k = cs.transform !== "none" ? "transform" : (cs.translate && cs.translate !== "none") ? `translate:${cs.translate}` : (cs.scale && cs.scale !== "none") ? `scale:${cs.scale}` : (cs.rotate && cs.rotate !== "none") ? `rotate:${cs.rotate}` : cs.perspective !== "none" ? "perspective" : cs.filter !== "none" ? "filter" : cs.backdropFilter && cs.backdropFilter !== "none" ? "backdrop-filter" : /paint|layout|strict|content/.test(cs.contain) ? `contain:${cs.contain}` : /transform|filter/.test(cs.willChange) ? `will-change:${cs.willChange}` : cs.containerType && cs.containerType !== "normal" ? `container-type:${cs.containerType}` : ""
      if (k) why = `${a.tagName.toLowerCase()}${a.id ? "#" + a.id : ""}.${Array.from(a.classList).slice(0, 5).join(".")} (${k})`
      a = a.parentElement
    }
    const es = getComputedStyle(ed)
    return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), w: innerWidth, h: innerHeight, why, clientH: document.documentElement.clientHeight, css: `height:${es.height} bottom:${es.bottom} max-height:${es.maxHeight} position:${es.position}` }
  }, EDITOR_DIALOG_SELECTOR).catch(() => null)
  if (!r) return "; no editor dialog found on screen"
  const full = r.top <= 0 && r.left <= 0 && r.bottom >= r.h - 1 && r.right >= r.w - 1
  return full ? "; the editor covers the viewport" : `; the editor does NOT cover the viewport (${r.left},${r.top})–(${r.right},${r.bottom}) of ${r.w}×${r.h} [documentElement.clientHeight ${r.clientH}; ${r.css}]${r.why ? `, containing block: ${r.why}` : ", no transformed/contained ancestor"}`
}

/** Interactive states. Each returns a short note of what it did (shown in the manifest). */
const STEPS: Record<string, (page: Page) => Promise<string>> = {
  "open-design-studio": async (page) => {
    await page.getByRole("button", { name: /Design Studio/ }).first().click({ timeout: 60_000 })
    await page.waitForTimeout(4000)
    // choose the trifold template if a template picker is shown
    const tri = page.getByRole("button", { name: /tri-?fold/i }).first()
    let note = "opened the Design Studio (no trifold entry found on screen)"
    if (await tri.count()) { await tri.click(); await page.waitForTimeout(5000); note = "opened the Design Studio and chose the trifold template" }
    else {
      const triText = page.getByText(/tri-?fold/i).first()
      if (await triText.count()) { await triText.click(); await page.waitForTimeout(5000); note = "opened the Design Studio and clicked the trifold entry" }
    }
    return note + (await editorCoverage(page))
  },
  "open-design-studio-gallery": async (page) => {
    await page.getByRole("button", { name: /Design Studio/ }).first().click({ timeout: 60_000 })
    await page.getByText(/tri-?fold/i).first().waitFor({ timeout: 60_000 }).catch(() => {})
    await page.waitForTimeout(2500)
    return "opened the Design Studio's template gallery (no template chosen)"
  },
  "drive-save-conflict": async (page) => {
    // A second tab's save lands while this one is open (the race design-store.ts saveDesign refuses as a conflict): the stored
    // design moves to the next revision with page 1's background changed; this tab then edits the same field, and its
    // autosave (1.5 s) meets the newer revision.
    const opened = await STEPS["open-design-studio"](page)
    const raced = await raceDesign((doc) => { doc.pages[0].background = "#f4efe6" })
    if (!raced) return `${opened}; no stored design to race`
    await page.getByRole("radiogroup", { name: "Background" }).getByRole("radio").first().click({ timeout: 30_000 })
    const dialog = page.getByRole("dialog", { name: /save conflict/i }).first()
    await dialog.waitFor({ timeout: 45_000 })
    await page.waitForTimeout(1500)
    const heading = (await dialog.locator("h2, h3").first().innerText().catch(() => "")).trim()
    return `${opened}; another tab saved revision ${raced}; this tab's background edit met it — the merge dialog is open ("${heading}")`
  },
  "drive-restore-conflict": async (page) => {
    // Name a version, let a second tab's save land, then restore the version: design-store.ts refuses the restore (it would
    // replace a save this tab has not seen) and the editor offers "load the latest" / "load latest, then restore".
    const opened = await STEPS["open-design-studio"](page)
    await page.getByRole("button", { name: /Name a version/ }).first().click({ timeout: 30_000 })
    await page.getByLabel("Version name").fill("Proof for the seller")
    await page.getByLabel("Versions").getByRole("button", { name: /^Save$/ }).click()
    await page.getByLabel("Versions").getByRole("button", { name: /^Restore$/ }).first().waitFor({ timeout: 30_000 })
    const raced = await raceDesign((doc) => { doc.pages[0].background = "#f4efe6" })
    if (!raced) return `${opened}; named a version; no stored design to race`
    await page.getByLabel("Versions").getByRole("button", { name: /^Restore$/ }).first().click()
    const dialog = page.getByRole("dialog", { name: /restore met a newer save/i }).first()
    await dialog.waitFor({ timeout: 45_000 })
    await page.waitForTimeout(1500)
    const heading = (await dialog.locator("h2, h3").first().innerText().catch(() => "")).trim()
    return `${opened}; named "Proof for the seller"; another tab saved revision ${raced}; Restore was refused — the restore dialog is open ("${heading}")`
  },
  "newsletter-generate": async (page) => {
    // The only preview the newsletter wizard has is Step 4, which renders the sections Step 3's AI generation wrote. With no AI
    // gateway key in the harness, this records what the agent is shown when that generation cannot run.
    await page.getByRole("button", { name: /Create Newsletter/ }).first().click({ timeout: 60_000 })
    await page.getByPlaceholder("e.g. Q2 Market Update Newsletter").fill("Harbor market note — December")
    await page.getByPlaceholder("e.g. Spring market trends and buyer tips").fill("What changed in the Harbor neighborhood this month")
    await page.getByRole("button", { name: /^Next/ }).click()
    await page.waitForTimeout(800)
    await page.getByRole("button", { name: /^Next/ }).click()
    await page.waitForTimeout(800)
    await page.getByRole("button", { name: /Generate Content/ }).first().click({ timeout: 30_000 })
    // the answer arrives as a sonner toast, which leaves after ~4 s: hold it on screen (sonner pauses while hovered) so the
    // screenshot shows what the agent was told
    const toast = page.locator("[data-sonner-toast]").first()
    const told = await toast.waitFor({ timeout: 60_000 }).then(() => true).catch(() => false)
    if (told) await toast.hover().catch(() => {})
    const shown = told ? (await toast.innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 200) : ""
    return `wizard → Step 3 → Generate Content pressed (no AI gateway in the harness); the agent is told: ${shown ? `"${shown}" (a toast; held by hover for the picture)` : "nothing (no toast within 60 s)"}`
  },
  "open-create-presentation": async (page) => {
    // Studio → Create → Book / Presentation (artifact-pdf-studio.tsx): the listing-deck tab, the stored presentation, and the
    // "Which copy" choice (the agent's private meeting copy vs the sendable seller copy).
    const tab = page.getByRole("tab", { name: /Listing \/ CMA presentation/ }).first()
    await tab.scrollIntoViewIfNeeded({ timeout: 60_000 })
    await tab.click()
    await page.waitForTimeout(1500)
    const select = page.locator("select").filter({ has: page.locator("option", { hasText: "Choose a presentation" }) }).first()
    let chose = "no stored presentation offered"
    if (await select.count()) {
      const opts = await select.locator("option").allTextContents()
      const pick = opts.find((o) => !/Choose a presentation/.test(o))
      if (pick) { await select.selectOption({ label: pick }); chose = `chose "${pick.trim()}"` }
    }
    await page.getByRole("radiogroup", { name: /Which copy/ }).first().scrollIntoViewIfNeeded().catch(() => {})
    return `Create → Listing / CMA presentation; ${chose}; the copy choice is on screen`
  },
}

async function capture(browser: Browser, plan: PagePlan, persona: string | null, variant: "data" | "empty" | "error", width: number): Promise<ShotRecord> {
  await backend("/__preview/reset")
  // THE ERROR STATE (wave 159 round QZ, lane QU0): the plan names the tables whose reads are refused (42501) for this shot.
  if (variant === "error" && plan.errorTables?.length) await backend(`/__preview/fail?tables=${encodeURIComponent(plan.errorTables.join(","))}`)
  const ctx = await newContext(browser, persona, width)
  const page = await ctx.newPage()
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  const failedRequests: string[] = []
  // the FIRST LINE of a message whole, the rest cut (./harness-probes.ts keepFirstLine): a 300-character cut read "AI_GAT…"
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(keepFirstLine(m.text())) })
  page.on("pageerror", (e) => pageErrors.push(keepFirstLine(e.message)))
  page.on("requestfailed", (r) => { if (!/_next\/webpack-hmr|__nextjs_original-stack-frame|turbopack-hmr/.test(r.url())) failedRequests.push(`${r.method()} ${r.url().replace(APP, "").slice(0, 140)} — ${r.failure()?.errorText ?? "failed"}`) })
  page.on("response", (r) => { if (r.status() >= 400 && !/favicon|__nextjs/.test(r.url())) failedRequests.push(`${r.status()} ${r.request().method()} ${r.url().replace(APP, "").replace(BACKEND, "[backend]").slice(0, 140)}`) })
  const t0 = Date.now()
  let status: number | null = null
  // every byte the app server sent this page (the document and each RSC / server-action answer) — the canary scan reads it
  const payloads: string[] = []
  if (plan.canaries?.length) page.on("response", (r) => { if (r.url().startsWith(APP) && !/\/_next\/static\//.test(r.url())) r.text().then((t) => payloads.push(t)).catch(() => {}) })
  try {
    const resp = await page.goto(`${APP}${plan.path}`, { waitUntil: "domcontentloaded", timeout: 300_000 })
    status = resp?.status() ?? null
  } catch (e) { pageErrors.push(`navigation: ${(e as Error).message.slice(0, 200)}`) }
  await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {})
  await sleep(2500)
  // A seat that has accepted the current terms: press the banner's own "I accept" (the action writes to the fixture only).
  const tos = page.getByRole("button", { name: /^I accept$/ }).first()
  if (await tos.count().catch(() => 0)) { await tos.click().catch(() => {}); await sleep(2000) }
  let stepNote: string | undefined
  if (plan.steps && variant === "data" && STEPS[plan.steps]) {
    try { stepNote = await STEPS[plan.steps](page) } catch (e) { stepNote = `step failed: ${(e as Error).message.slice(0, 160)}` }
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {})
  }
  const ms = Date.now() - t0
  const m = await measure(page, plan.primary ?? [], pageErrors)
  // the layout audit, at the plan's own viewport (before the capture grows it): what a person sees on the first screen
  const layout = await page.evaluate(layoutAuditExpression({ maxNodes: 6000 }))
    .then((snap) => analyzeLayout(snap as LayoutSnapshot))
    .catch((e) => { pageErrors.push(`layout audit: ${(e as Error).message.slice(0, 200)}`); return null })
  let canaryHits: ShotRecord["canaryHits"]
  if (plan.canaries?.length) {
    const text = await page.evaluate(() => document.body.innerText)
    const dom = await page.evaluate(() => document.documentElement.outerHTML)
    canaryHits = scanCanaries(plan.canaries, text, payloads.join("\n") + "\n" + dom)
  }
  const file = `${plan.id}${variant === "empty" ? "--empty" : variant === "error" ? "--error" : ""}@${width}.png`
  // where each scroller stood when the page opened: a strip that brought its own active tab into view is put back THERE after
  // the walk, not at 0 (zeroing it photographed the studio's and the buyer portal's open tab off-screen, which no user sees)
  await page.evaluate(() => { (window as any).__pvScroll = new Map(Array.from(document.querySelectorAll("body *")).filter((e) => e.scrollLeft > 0).map((e) => [e, e.scrollLeft])) })
  const keyboard = await keyboardWalk(page, plan.primary ?? [])
  // the keyboard walk scrolled the page, the shell's inner scroll container and any tab strip; put every scroller back at its start
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); window.scrollTo(0, 0); const before = (window as any).__pvScroll as Map<Element, number> | undefined; for (const el of Array.from(document.querySelectorAll("body *"))) { const he = el as HTMLElement; const left = before?.get(he) ?? 0; if (he.scrollTop > 0) he.scrollTop = 0; if (he.scrollLeft !== left) he.scrollTo({ left, behavior: "instant" }) } })
  // The app shell scrolls INSIDE a full-height container, so a "full page" screenshot stops at the viewport. Grow the
  // viewport to the tallest scroll container's content (capped) and shoot that. The shell's menu rail (nav[aria-label=Main])
  // is NOT a page: it scrolls on its own inside the screen's height, and growing the shot to ITS length drew 1,000–1,800 px
  // of blank page beside it on every desktop capture (round-QZ reviewers S3/S5) — a band no user ever sees.
  const tall = await page.evaluate(() => {
    let max = document.documentElement.scrollHeight
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      const cs = getComputedStyle(el)
      if (!/(auto|scroll)/.test(cs.overflowY)) continue
      if (el.closest('nav[aria-label="Main"]')) continue
      const he = el as HTMLElement
      if (he.scrollHeight <= he.clientHeight + 4 || he.clientHeight < window.innerHeight * 0.5) continue
      const r = he.getBoundingClientRect()
      max = Math.max(max, r.top + he.scrollHeight + (window.innerHeight - r.bottom))
    }
    return Math.ceil(max)
  })
  const vp = page.viewportSize()!
  // a full-viewport app (the Design Studio editor) is shot at the viewport it lays itself out in, never stretched
  // Chromium captures at most ~16k device pixels in one dimension, so the cap scales with the device pixel ratio
  const height = plan.fitViewport ? vp.height : Math.min(Math.max(vp.height, tall), Math.floor(16000 / Math.max(1, SCALE)))
  // A page taller than the cap is CUT (the round-QZ owner captures at 360/390 stopped near 16,070 px with nothing saying so):
  // the manifest records the content height beside the captured one, and the run log says "TRUNCATED".
  const captureHeight = captureHeightVerdict(plan.fitViewport ? vp.height : Math.max(vp.height, tall), height)
  if (height > vp.height) { await page.setViewportSize({ width: vp.width, height }); await sleep(1200) }
  // the Next dev-mode indicator ("N issues" badge) is the dev server's, not the app's — keep it out of the picture
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" }).catch(() => {})
  // A PICTURE OF A LOADING PAGE IS NOT THE PAGE (wave 160): wait for the data, then assert nothing is still loading.
  let loading: string[] = []
  if (plan.settled) {
    const stillLoading = () => Array.from(document.querySelectorAll(".animate-pulse, .animate-spin, [aria-busy='true'], main p, main span"))
      .filter((e) => (e as HTMLElement).offsetParent !== null && (e.matches(".animate-pulse, .animate-spin, [aria-busy='true']") || /^(reading|loading|analy[sz]ing|checking)\b.*(…|\.\.\.)$/i.test((e.textContent ?? "").trim())))
      .map((e) => (e.textContent ?? "").trim().slice(0, 60) || String(e.className).slice(0, 60))
    for (let i = 0; i < 90 && (loading = await page.evaluate(stillLoading)).length > 0; i++) await sleep(1000)
    if (loading.length) pageErrors.push(`still loading: ${loading.slice(0, 3).join(" | ")}`)
  }
  const shot = !loading.length && await page.screenshot({ path: join(OUT, file), timeout: 120_000 }).then(() => true).catch(() => false)
  const labelPx = shot ? await stampLabel(join(OUT, file), captionFor(TREE, plan.id, variant, width, persona), SCALE).catch(() => undefined) : undefined
  const finalUrl = page.url().replace(APP, "")
  await ctx.close()
  return {
    page: plan.id, title: plan.title, tree: TREE, persona, variant, width, file, status, finalUrl, redirected: finalUrl.split("?")[0] !== plan.path.split("?")[0], ms,
    consoleErrors: [...new Set(consoleErrors)].slice(0, 20), pageErrors: [...new Set(pageErrors)].slice(0, 10), failedRequests: [...new Set(failedRequests)].slice(0, 20),
    clipped: m.clipped, ellipsis: m.ellipsis, horizontalScroll: m.horizontalScroll, keyboard, deadControls: m.dead, headings: m.headings, bodyTextSample: m.bodyTextSample, stepNote,
    ...(plan.canaries?.length ? { canaryHits, canariesChecked: plan.canaries.length } : {}),
    ...(labelPx ? { labelPx } : {}),
    ...(layout ? {
      clippedByAncestor: layout.clippedByAncestor, pastViewportRight: layout.pastViewportRight, textOverlaps: layout.textOverlaps,
      occluded: layout.occluded, ellipsisTexts: layout.ellipsisTexts, innerHorizontalScroll: layout.innerHorizontalScroll, layoutCounts: layout.counts,
    } : {}),
    captureHeight,
    ...(serverLostDuringShot(failedRequests) ? { serverLost: true as const } : {}),
    ...(shot ? {} : { imageMissing: true as const }),
  }
}

/** This capture's own server only (start-dev.sh records it); another lane's server is neither counted nor touched. */
function nextRssGb(): number {
  if (!TREE_DIR || !LOG_DIR) return 0
  const own = ownDevServer(LOG_DIR, TREE_DIR)
  return own.pid === null ? 0 : ownRssGb(own.pid)
}

async function appReady(timeoutMs = 240_000): Promise<boolean> {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    try { const r = await fetch(`${APP}/login`, { redirect: "manual" }); if (r.status === 200) return true } catch { /* not yet */ }
    await sleep(3000)
  }
  return false
}

/** The dev server grows with every compiled route; restart it (one at a time, never two) before it nears the box limit. */
async function memoryGuard(limitGb = RSS_LIMIT_GB): Promise<void> {
  const rss = nextRssGb()
  const alive = await fetch(`${APP}/login`, { redirect: "manual" }).then((r) => r.status > 0).catch(() => false)
  if (alive && rss < limitGb) return
  if (!TREE_DIR || !LOG_DIR) { if (!alive) throw new Error("next dev is down and no --tree-dir/--log-dir was given to restart it"); return }
  console.log(`[memory guard] next dev ${alive ? `RSS ${rss.toFixed(1)} GB ≥ ${limitGb} GB` : "is down"} — restarting`)
  const stopped = await stopOwnDevServer(LOG_DIR, TREE_DIR)
  console.log(`[memory guard] ${stopped.reason}`)
  // without a pidfile nothing was killed: a live server is left as it is, and a dead one is started again below
  if (!stopped.stopped && alive) return
  await sleep(1000)
  execSync(`${join(process.cwd(), "scripts/preview/start-dev.sh")} ${TREE_DIR} ${LOG_DIR}`, { stdio: "inherit" })
  if (!(await appReady())) throw new Error("next dev did not come back")
  // PREWARM the badge route after every restart (lane WS, report 159WS): it is the shell's only source of the tenant name and the
  // Command Center item, and on a cold server it answered AFTER the first page was shot — so the first shot after each restart lost
  // the rail's tenant name and its current item (logs-p9f/next-dev.log:19-20,48,77). Compiling it here, before the next shot, is
  // what the run scripts' one-time curl already did for the first server only. Unauthenticated: the compile is the point.
  await fetch(`${APP}/api/dashboard/badge-counts`, { redirect: "manual", signal: AbortSignal.timeout(300_000) }).catch(() => undefined)
}

async function main() {
  const manifestPath = join(OUT, "manifest.json")
  const prior: ShotRecord[] = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")).shots ?? [] : []
  // A resume keeps a prior shot only if its IMAGE is on disk. WAS `s.status !== null`: the record names its file before the
  // screenshot is known to have been written (page.screenshot's failure is caught to false), so a shot lost to a dev-server
  // restart read as captured and a resume never re-took it (admin-phone-settings@1440, pass-6 capture, 2026-12-24).
  // ... and only if the app's server stayed up through it (serverLostDuringShot, read from failedRequests so a record written
  // before the flag existed is judged the same way).
  const shots: ShotRecord[] = RESUME ? prior.filter((s) => s.status !== null && !!s.file && existsSync(join(OUT, s.file)) && !serverLostDuringShot(s.failedRequests ?? [])) : prior.filter((s) => ONLY.length > 0 && !ONLY.includes(s.page))
  const have = (page: string, width: number, variant: "data" | "empty" | "error") => RESUME && shots.some((s) => s.page === page && s.width === width && s.variant === variant)
  let browser = await chromium.launch()
  // a headless Chromium that died (it sets its own OOM score above the dev server's) is relaunched, never silently skipped
  const live = async () => { if (!browser.isConnected()) { console.log("[browser] relaunching headless Chromium"); browser = await chromium.launch() } return browser }
  try {
    let lastRoute = ""
    for (const plan of PAGES) {
      if (ONLY.length && !ONLY.includes(plan.id)) continue
      // a plan that names its own widths (the editor-conflict plans: 1024 and 1440) is taken at those only (pages.ts widthsFor)
      const widths = widthsFor(plan, BASE_WIDTHS, NO_EXTRA ? [] : EXTRA_WIDTHS)
      const route = plan.path.split("?")[0]
      for (const w of widths) {
        if (have(plan.id, w, "data")) continue
        // before a NEW route compiles, restart at the normal limit; between widths of the same (compiled) route — or a plan on
        // the route the previous plan already compiled — only at the same-route limit
        await memoryGuard(route !== lastRoute ? RSS_LIMIT_GB : Math.max(RSS_LIMIT_GB, SAME_ROUTE_RSS_GB))
        lastRoute = route
        const rec = await capture(await live(), plan, plan.persona, "data", w)
        shots.push(rec)
        console.log(`${plan.id}@${w}: ${rec.status} ${rec.finalUrl} ${rec.ms}ms console=${rec.consoleErrors.length} pageErr=${rec.pageErrors.length} failed=${rec.failedRequests.length} clipped=${rec.clipped.length} hscroll=${rec.horizontalScroll ? rec.horizontalScroll.scrollWidth : 0} dead=${rec.deadControls.length} kb=${rec.keyboard.reached.length}/${(plan.primary ?? []).length}${rec.layoutCounts ? ` cut=${rec.layoutCounts.clippedByAncestor} pastRight=${rec.layoutCounts.pastViewportRight} overlaps=${rec.layoutCounts.textOverlaps} occluded=${rec.layoutCounts.occluded} ellipsis=${rec.layoutCounts.ellipsisTexts} innerHscroll=${rec.layoutCounts.innerHorizontalScroll}` : " layout=unmeasured"}${rec.captureHeight?.truncatedAtPx ? ` TRUNCATED at ${rec.captureHeight.truncatedAtPx}px of ${rec.captureHeight.contentPx}px` : ""}${rec.canaryHits ? ` canaries=${rec.canaryHits.length}/${rec.canariesChecked}` : ""}${rec.imageMissing ? " IMAGE NOT SAVED (screenshot refused) — --resume retakes it" : ""}${rec.stepNote ? " step: " + rec.stepNote : ""}`)
        writeFileSync(manifestPath, JSON.stringify({ tree: TREE, app: APP, label: SCREEN_LABEL, scale: SCALE, generated: new Date().toISOString(), personas: Object.fromEntries(Object.values(PERSONAS).map((p) => [p.key, p.label])), shots }, null, 2))
      }
      if (!NO_EMPTY && plan.emptyPersona && !have(plan.id, 1440, "empty")) {
        await memoryGuard(Math.max(RSS_LIMIT_GB, SAME_ROUTE_RSS_GB))
        const rec = await capture(await live(), plan, plan.emptyPersona, "empty", 1440)
        shots.push(rec)
        console.log(`${plan.id}--empty@1440: ${rec.status} ${rec.finalUrl} console=${rec.consoleErrors.length} pageErr=${rec.pageErrors.length}`)
        writeFileSync(manifestPath, JSON.stringify({ tree: TREE, app: APP, label: SCREEN_LABEL, scale: SCALE, generated: new Date().toISOString(), personas: Object.fromEntries(Object.values(PERSONAS).map((p) => [p.key, p.label])), shots }, null, 2))
      }
      // the error state: the plan's own persona with its named reads refused (42501) — one shot at 1440 and one at 390
      if (plan.errorTables?.length) {
        for (const w of [1440, 390]) {
          if (have(plan.id, w, "error")) continue
          await memoryGuard(Math.max(RSS_LIMIT_GB, SAME_ROUTE_RSS_GB))
          const rec = await capture(await live(), plan, plan.persona, "error", w)
          shots.push(rec)
          console.log(`${plan.id}--error@${w}: ${rec.status} ${rec.finalUrl} console=${rec.consoleErrors.length} pageErr=${rec.pageErrors.length}`)
          writeFileSync(manifestPath, JSON.stringify({ tree: TREE, app: APP, label: SCREEN_LABEL, scale: SCALE, generated: new Date().toISOString(), personas: Object.fromEntries(Object.values(PERSONAS).map((p) => [p.key, p.label])), shots }, null, 2))
        }
      }
    }
  } finally {
    await browser.close()
  }
}

void main()
