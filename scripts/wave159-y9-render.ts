#!/usr/bin/env tsx
/**
 * scripts/wave159-y9-render.ts — WAVE 159 · ROUND Y · LANE Y9 · gate G159-N24, RENDERED.
 * COMPONENT RENDER, NOT A LIVE APP — every screenshot carries that banner, and every name on it is SIMULATED (fake).
 *
 * WHAT IS RENDERED (said plainly):
 *   The REAL client components of the tree being judged, bundled for the browser with esbuild and run by React in Chromium
 *   (hydration, effects, scrolling and clicks are REAL), styled by that tree's REAL app/globals.css compiled with the installed
 *   Tailwind v4:
 *     · profile      — app/p/[agentSlug]/profile-lead-capture-form.tsx in the /p page's aside (the layout classes are copied from
 *                      app/p/[agentSlug]/page.tsx, and a drift check below proves that file still carries them), with the REAL
 *                      floating app/components/public-site/SiteChatLauncher.tsx — the owner's screenshot showed that bubble on
 *                      the marketing box — and the REAL cookie banner (SiteConsentBanner, which the root layout renders);
 *     · demo         — app/demo/demo-request-form.tsx (the platform's own form) in the /demo page's column;
 *     · get-started  — app/get-started/get-started-form.tsx (the platform's own form) in the /get-started column;
 *     · home-value   — the ONE consent component alone, with the props the home-value client passes it (door home_value,
 *                      direct mail offered; app/home-value/[agentSlug]/home-value-client.tsx shows it after a valuation).
 *   The server actions are stubs (every write answers "Component render — nothing is saved"); the platform's marketing-email
 *   words are the tree's REAL wording-store entry rendered with the platform's name, shown in its HELD state (no approval is
 *   recorded anywhere — SIMULATED activation state). NOT RUN: Next.js, the server pages around the forms, a session, the
 *   database, the chat iframe, any submit.
 *
 * WIDTHS: 1440×900 (desktop) · 768×1024 (tablet, exactly md) · 375×812 (phone).
 * CHECKS (AFTER expectations; on the base tree they are the measured difference): no page error; no sideways scroll; the
 *   c15:2026-12-09 two-box component; Box A and Box B separate native checkboxes, both UNCHECKED, each labelled; their words at
 *   least 12 px with at least 4.5:1 contrast (WCAG 1.4.3); each box's target at least 24×24 px (WCAG 2.5.8); ONE sender names
 *   both boxes and the other business neither; a separate, unchecked marketing-email preference; the Privacy Notice and Terms
 *   linked beside the boxes; COUNSEL REVIEW REQUIRED shown; an OPTIONAL phone field; no retired business name anywhere on the
 *   page; (profile) with Box B scrolled under the bubble's corner, nothing on Box B is covered — the bubble steps aside — and it
 *   comes back once the form is away; (1440) Box B ticks independently of Box A by pointer and Box A by keyboard; the cookie
 *   banner on a first visit: "Accept all" and "Necessary only" equal, two unchecked category switches, the retention and
 *   embed-scope notes, a saved "Necessary only" closes it, and a browser sending Global Privacy Control is told it is honored.
 * POSITIVE CONTROLS: the contrast meter reads 21:1 and 1:1; the hit sampler sees the bubble when it is forced visible over Box B;
 *   the collision is real (the bubble WOULD cover Box B) at least once; the retired-name finder catches each name in a specimen.
 *
 * Writes ONLY under W159Y9R_ARTIFACTS (default: os.tmpdir()/wave159-y9-ux) — never inside the repository. Not in the guard
 * chain (CI has no Chromium); scripts/wave159-y9-guard.ts holds the server-render half of N24 in the chain.
 * Run (AFTER):  PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/wave159-y9-render.ts
 * Run (BEFORE): W159Y9R_ROOT=<base tree> W159Y9R_LABEL=before …the same command
 */
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs"
import { join, dirname } from "node:path"
import { tmpdir } from "node:os"
import { fileURLToPath, pathToFileURL } from "node:url"
import { stripComments } from "./strip-comments"
import { mentionsFigure } from "./figure-absence"

const HERE = join(dirname(fileURLToPath(import.meta.url)), "..")
const ROOT = process.env.W159Y9R_ROOT || HERE
const LABEL = process.env.W159Y9R_LABEL || (ROOT === HERE ? "after" : "before")
const OUT = process.env.W159Y9R_ARTIFACTS || join(tmpdir(), "wave159-y9-ux")
const WORK = join(OUT, `.work-${LABEL}`)
mkdirSync(WORK, { recursive: true })
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail).slice(0, 400)}`}`) }
}

// ── FIXTURES — SIMULATED; every name is fake ──
const TENANT_BRAND = "Harbor Realty (fake)"
const AGENT_NAME = "Robin Example (fake)"
const ACCENT = "#0f172a"
// THE RETIRED NAMES, assembled from fragments so this file does not carry them either (the owner's never-hardcode list).
const RETIRED_NAMES = [["Your Home Sold", " Guaranteed"], ["The Kl", "ing Group"], ["AX", "EN Realty"], ["Deb", "orah Kl", "ing"]].map((f) => f.join(""))
const retiredNamesIn = (text: string): string[] => RETIRED_NAMES.filter((n) => mentionsFigure(text.toLowerCase(), n.toLowerCase()))
const WIDTHS: Array<[number, number]> = [[1440, 900], [768, 1024], [375, 812]]
const BANNER = "Component render, not a live app — SIMULATED (fake) names"

function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const resolveAlias = (spec: string): string | null =>
  spec.startsWith("@/components/") ? aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)
  : spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null

/** A "use server" module as the browser sees it: every exported action answers "nothing is saved" (names read from the
 *  module's stripped source, so an action another lane adds cannot break the bundle); `keep` answers the reads. */
function serverActionStub(rel: string, keep: Record<string, string>): string {
  const p = join(ROOT, rel)
  const names = existsSync(p) ? [...new Set([...stripComments(readFileSync(p, "utf8")).matchAll(/export\s+async\s+function\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]))] : []
  return [
    `const refused = async () => ({ success: false, ok: false, error: "Component render — nothing is saved." })`,
    ...Object.entries(keep).map(([n, body]) => `export const ${n} = ${body}`),
    ...names.filter((n) => !(n in keep)).map((n) => `export const ${n} = refused`),
  ].join("\n")
}
const BROWSER_STUBS: Record<string, string> = {
  "@/app/actions/agent-public-profile": serverActionStub("app/actions/agent-public-profile.ts", {}),
  "@/app/actions/superadmin/platform-growth": serverActionStub("app/actions/superadmin/platform-growth.ts", { getPlatformMarketingConsent: "async () => window.__Y9.mkt" }),
  "@vercel/analytics/next": "export function Analytics() { return null }",
  "next/link": `import { createElement } from "react"; export default function Link({ href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest }) { return createElement("a", { ...rest, href: typeof href === "string" ? href : String(href?.pathname ?? "") }, children) }`,
  "next/navigation": `export const usePathname = () => "/"; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} }); export const useSearchParams = () => new URLSearchParams("")`,
}

type Scenario = { key: string; who: string; brand: string; other: string; launcher: boolean; page: string }
const SCENARIOS: Scenario[] = [
  { key: "profile", who: "a visitor on an agent's public profile (a tenant form, with the floating chat bubble)", brand: TENANT_BRAND, other: "", launcher: true, page: "app/p/[agentSlug]/page.tsx" },
  { key: "demo", who: "a visitor on the platform's demo request form", brand: "", other: TENANT_BRAND, launcher: false, page: "app/demo/page.tsx" },
  { key: "get-started", who: "a visitor on the platform's get-started form", brand: "", other: TENANT_BRAND, launcher: false, page: "app/get-started/page.tsx" },
  { key: "home-value", who: "the consent component with the home-value door's props (a tenant form, direct mail offered)", brand: TENANT_BRAND, other: "", launcher: false, page: "app/home-value/[agentSlug]/home-value-client.tsx" },
]

async function bundle(): Promise<string> {
  const esbuild = await import("esbuild")
  const entry = join(WORK, "entry.tsx")
  const f = (rel: string) => JSON.stringify(join(ROOT, rel))
  writeFileSync(entry, `import { createElement } from "react"
import { createRoot } from "react-dom/client"
import { ProfileLeadCaptureForm } from ${f("app/p/[agentSlug]/profile-lead-capture-form.tsx")}
import { SiteChatLauncher } from ${f("app/components/public-site/SiteChatLauncher.tsx")}
import { DemoRequestForm } from ${f("app/demo/demo-request-form.tsx")}
import { GetStartedForm } from ${f("app/get-started/get-started-form.tsx")}
import { ConsentBoxes, useConsentBoxes, SiteConsentBanner } from ${f("app/components/forms/ConsentBoxes.tsx")}
import { Card, CardContent } from "@/components/ui/card"
const y9 = window.__Y9
const SAMPLE = ["About Robin (sample)", "Recent sales (sample)", "Neighborhoods served (sample)", "What clients say (sample)", "Office hours (sample)"]
function Filler() {
  return <>{SAMPLE.map((t) => (
    <Card key={t}><CardContent className="p-6"><h2 className="text-base font-semibold mb-2">{t}</h2>
      <p className="text-sm text-gray-700 leading-relaxed">Sample paragraph for the component render. Nothing here is a real person, listing or business; it only gives the page the height a real profile has, so the form can be scrolled under the chat bubble and away from it again.</p>
      <p className="mt-3 text-sm text-gray-700 leading-relaxed">A second sample paragraph, for the same reason.</p></CardContent></Card>))}</>
}
function Profile() {
  // the layout classes of app/p/[agentSlug]/page.tsx (the drift check proves that file still carries each one)
  return (<div className="min-h-screen bg-gray-50">
    <header className="bg-white border-b" style={{ borderTopColor: y9.accent, borderTopWidth: 4 }}>
      <div className="max-w-5xl mx-auto px-6 py-8 flex flex-col sm:flex-row gap-6 items-start"><div><h1 className="text-2xl font-bold">{y9.agentName}</h1><p className="text-sm text-gray-600">{y9.tenantBrand}</p></div></div>
    </header>
    <main className="max-w-5xl mx-auto px-6 py-8 space-y-6">
      <aside className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6"><Card className="lg:self-start"><CardContent className="p-4 text-xs text-gray-600">Brokerage (sample)</CardContent></Card></aside>
      <div className="space-y-6"><Filler />
        <Card id="contact" style={{ borderTopColor: y9.accent, borderTopWidth: 3 }}><CardContent className="p-5 sm:p-6">
          <h2 className="text-lg font-semibold mb-1">Get in touch with Robin</h2>
          <p className="text-sm text-gray-600 mb-4">Tell Robin a little about what you&apos;re looking for, and Robin will reply by email or phone.</p>
          <ProfileLeadCaptureForm agentId="agent-sample" agentUserId="user-sample" brokerageId="brokerage-sample" agentName={y9.agentName} brand={y9.accent} consentBrandName={y9.tenantBrand} />
        </CardContent></Card>
      </div>
    </main>
    <div className="bg-white"><footer className="border-t bg-white"><div className="max-w-5xl mx-auto px-6 py-4 text-xs text-gray-600 text-center">Equal Housing Opportunity. Real estate services provided by {y9.tenantBrand}.</div></footer>
    <SiteChatLauncher brokerageSlug="harbor-realty-fake" accentColor={y9.accent} assistantLabel="Harbor assistant (fake)" widgetQuery="agent=robin-example-fake" /></div>
    <SiteConsentBanner />
  </div>)
}
function Platform({ demo }) {
  return (<div className="min-h-screen bg-background"><div className={demo ? "max-w-2xl mx-auto px-6 py-14" : "max-w-5xl mx-auto px-6 py-14"}>
    <h1 className="text-3xl font-bold mb-6">{demo ? "Book a demo" : "Get started"}</h1>{demo ? <DemoRequestForm /> : <GetStartedForm source="get_started" />}</div><SiteConsentBanner /></div>)
}
function HomeValue() {
  const c = useConsentBoxes("home_value", y9.tenantBrand, ["email", "sms", "voice", "direct_mail"])
  return (<div className="min-h-screen bg-background"><div className="max-w-md mx-auto px-6 py-10"><Card><CardContent className="p-5">
    <ConsentBoxes {...c.boxProps} idPrefix="hv-agent-consent" className="pt-1" /></CardContent></Card></div><SiteConsentBanner /></div>)
}
const VIEWS = { profile: Profile, demo: () => <Platform demo />, "get-started": () => <Platform demo={false} />, "home-value": HomeValue }
createRoot(document.getElementById("y9-root")).render(createElement(VIEWS[y9.scenario]))
`)
  const out = join(WORK, "bundle.js")
  await esbuild.build({
    entryPoints: [entry], bundle: true, outfile: out, format: "iife", platform: "browser", jsx: "automatic", logLevel: "error",
    nodePaths: [join(ROOT, "node_modules"), join(HERE, "node_modules")], define: { "process.env.NODE_ENV": '"production"' }, minify: false,
    plugins: [{
      name: "y9-alias",
      setup(b: any) {
        b.onResolve({ filter: /.*/ }, (a: any) => {
          if (BROWSER_STUBS[a.path] !== undefined) return { path: a.path, namespace: "y9-stub" }
          const p = resolveAlias(a.path)
          return p ? { path: p } : undefined
        })
        b.onLoad({ filter: /.*/, namespace: "y9-stub" }, (a: any) => ({ contents: BROWSER_STUBS[a.path], loader: "js", resolveDir: ROOT }))
      },
    }],
  })
  return out
}

type BoxFacts = { present: boolean; id: string | null; type: string | null; checked: boolean; label: string; forOk: boolean; fontPx: number; contrast: number; w: number; h: number }
type Facts = {
  errors?: string[]; sw: number; iw: number; version: string | null; sender: string | null; fieldset: boolean
  a: BoxFacts; b: BoxFacts; email: { present: boolean; checked: boolean; separate: boolean }
  links: Array<{ text: string; href: string; contrast: number }>; counsel: boolean; phone: { present: boolean; required: boolean; note: boolean }; text: string
}

// The page-side measurements. No NAMED function inside page.evaluate is a problem only because tsx's keep-names wraps one in
// __name — every context defines a pass-through __name first (addInitScript), so the code below reads as written.
const SHIM = "window.__name = (f) => f"
async function measure(page: any): Promise<Facts> {
  return page.evaluate(() => {
    const cv = document.createElement("canvas"); cv.width = 1; cv.height = 1
    const cx = cv.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D
    const rgba = (c: string): number[] => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = "rgba(0,0,0,0)"; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
    const over = (top: number[], under: number[]) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1)
    const bgOf = (el: Element): number[] => {
      const layers: number[][] = []
      for (let n: Element | null = el; n; n = n.parentElement) { const c = rgba(getComputedStyle(n).backgroundColor); if (c[3] > 0) layers.push(c) }
      return layers.reverse().reduce((acc, l) => over(l, acc), [255, 255, 255, 1])
    }
    const lum = (c: number[]) => { const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
    const contrastOf = (el: Element) => { const bg = bgOf(el); const fg = over(rgba(getComputedStyle(el).color), bg); const [x, y] = [lum(fg), lum(bg)].sort((p, q) => q - p); return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100 }
    const comp = document.querySelector("[data-consent-component]")
    const boxOf = (label: HTMLLabelElement | null): any => {
      const input = label ? (label.querySelector("input") ?? (label.htmlFor ? document.getElementById(label.htmlFor) : null)) as HTMLInputElement | null : null
      if (!label || !input) return { present: false, id: null, type: null, checked: false, label: "", forOk: false, fontPx: 0, contrast: 0, w: 0, h: 0 }
      const r = label.getBoundingClientRect()
      const textEl = (label.querySelector("span") ?? label) as Element
      return { present: true, id: input.id || null, type: input.type, checked: input.checked, label: (label.innerText ?? "").trim(), forOk: !!input.id && label.htmlFor === input.id,
        fontPx: parseFloat(getComputedStyle(textEl).fontSize), contrast: contrastOf(textEl), w: Math.round(r.width), h: Math.round(r.height) }
    }
    // the c15:2026-12-09 boxes, else (an older tree) the closest equivalents: the marketing text box stands in for Box B
    const a = boxOf(comp?.querySelector('label[data-consent-box="box_a"]') as HTMLLabelElement | null)
    const b = boxOf((comp?.querySelector('label[data-consent-box="box_b"]') ?? comp?.querySelector('label[for$="-sms"]')) as HTMLLabelElement | null)
    const em = (comp?.querySelector('label[data-consent-box="marketing_email"] input') ?? document.querySelector('[data-consent-wording="platform_marketing_email_opt_in"] input')) as HTMLInputElement | null
    const links = [...(comp?.querySelectorAll("a[href]") ?? [])].map((x) => ({ text: (x.textContent ?? "").trim(), href: x.getAttribute("href") ?? "", contrast: contrastOf(x) }))
    const tel = document.querySelector('input[type="tel"]') as HTMLInputElement | null
    const se = document.scrollingElement as HTMLElement
    return {
      sw: se.scrollWidth, iw: window.innerWidth, version: comp?.getAttribute("data-consent-component") ?? null, sender: comp?.getAttribute("data-consent-sender") ?? null,
      fieldset: !!comp?.querySelector("fieldset > legend"), a, b,
      email: { present: !!em, checked: !!em?.checked, separate: !!em && em.id !== b.id && em.id !== a.id },
      links, counsel: /Prior express written consent for marketing calls and texts \(47 CFR 64\.1200\(a\)\(2\), \(f\)\(9\)\)/.test((comp as HTMLElement | null)?.innerText ?? ""),
      phone: { present: !!tel, required: !!tel?.required, note: /phone number/i.test((comp as HTMLElement | null)?.innerText ?? "") },
      text: document.body.innerText,
    }
  })
}

/** Scroll Box B under the bubble's corner, then read who is on top of it. */
async function bubbleOverBoxB(page: any): Promise<{ wouldCollide: boolean; hidden: boolean; state: string | null; hits: string[]; controlHits: string[] }> {
  await page.evaluate(() => {
    const t = document.querySelector('label[data-consent-box="box_b"]') ?? document.querySelector('[data-consent-component] label[for$="-sms"]')
    const l = document.querySelector('button[aria-label^="Chat with"]')
    if (!t || !l) return
    t.scrollIntoView({ block: "center" })
    window.scrollBy(0, t.getBoundingClientRect().bottom - l.getBoundingClientRect().bottom)
  })
  await page.waitForTimeout(350)
  return page.evaluate(() => {
    const t = document.querySelector('label[data-consent-box="box_b"]') ?? document.querySelector('[data-consent-component] label[for$="-sms"]')
    const l = document.querySelector('button[aria-label^="Chat with"]') as HTMLElement | null
    if (!t || !l) return { wouldCollide: false, hidden: false, state: null, hits: ["Box B or the bubble is missing"], controlHits: [] }
    const tr = t.getBoundingClientRect(), lr = l.getBoundingClientRect()
    const ix = { left: Math.max(tr.left, lr.left), right: Math.min(tr.right, lr.right), top: Math.max(tr.top, lr.top), bottom: Math.min(tr.bottom, lr.bottom) }
    const wouldCollide = ix.right > ix.left && ix.bottom > ix.top
    // sample Box B where the bubble would sit (the overlap) and across the box; every hit must belong to the consent component
    const pts: Array<[number, number]> = []
    const area = wouldCollide ? ix : { left: tr.left, right: tr.right, top: tr.top, bottom: tr.bottom }
    for (const fx of [0.15, 0.5, 0.85]) for (const fy of [0.25, 0.75]) pts.push([area.left + (area.right - area.left) * fx, area.top + (area.bottom - area.top) * fy])
    const who = (x: number, y: number) => { const e = document.elementFromPoint(x, y); return !e ? "nothing" : e.closest("[data-consent-component]") ? "consent" : e.closest('button[aria-label^="Chat with"]') ? "BUBBLE" : `${e.tagName.toLowerCase()}` }
    const hits = pts.filter(([x, y]) => x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight).map(([x, y]) => who(x, y))
    // POSITIVE CONTROL: force the bubble visible where it would sit — the same sampler must now see it
    const before = l.style.visibility
    l.style.visibility = "visible"
    const controlHits = wouldCollide ? pts.map(([x, y]) => who(x, y)) : []
    l.style.visibility = before
    return { wouldCollide, hidden: getComputedStyle(l).visibility === "hidden", state: l.getAttribute("data-chat-launcher"), hits, controlHits }
  })
}

async function main() {
  console.log(`WAVE 159 · ROUND Y · Y9 render (G159-N24) — ${LABEL.toUpperCase()} from ${ROOT === HERE ? "this tree" : ROOT}\n  output: ${OUT}`)
  check("POSITIVE CONTROL the retired-name finder catches each assembled name in a specimen and nothing in a clean sentence",
    RETIRED_NAMES.every((n) => retiredNamesIn(`Sold by ${n} last spring.`).length === 1) && retiredNamesIn(`Sold by ${TENANT_BRAND} last spring.`).length === 0)
  // drift control: the profile replica's layout classes are still the real page's
  const pageSrc = existsSync(join(ROOT, "app/p/[agentSlug]/page.tsx")) ? stripComments(readFileSync(join(ROOT, "app/p/[agentSlug]/page.tsx"), "utf8")) : ""
  // Wave 159 round QZ (lane SE): the form moved to the wide column and the launcher to the very end (after the footer).
  // PIN MOVED (wave 159 round QZ, lane XF): WAS the three-column grid, the md:col-span-2 column and the md:col-start-3 aside. The
  // page is stacked now — the listings band across the page, then the form across it — and the footer and the launcher share
  // one white ground; the replica above carries the new classes, and this check still proves the page carries each one.
  const LAYOUT = ["max-w-5xl mx-auto px-6 py-8 space-y-6", '<aside className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6"', "<SiteChatLauncher", "<ProfileLeadCaptureForm"]
  const order = ["<ProfileLeadCaptureForm", "</footer>", "<SiteChatLauncher"].map((t) => pageSrc.indexOf(t))
  check("the profile replica's layout classes are the real /p page's (app/p/[agentSlug]/page.tsx still carries each one, and mounts the launcher after the footer as the replica does)",
    LAYOUT.every((c) => pageSrc.includes(c)) && order.every((i, k) => i >= 0 && (k === 0 || i > order[k - 1])), { missing: LAYOUT.filter((c) => !pageSrc.includes(c)), order })

  const cc = await import(pathToFileURL(join(ROOT, "lib/kernel/compliance/consent-component.ts")).href)
  const PLATFORM: string = cc.PLATFORM_CONTROLLER_NAME ?? "VIPAgents.ai"
  for (const s of SCENARIOS) { if (!s.brand) s.brand = PLATFORM; if (!s.other) s.other = PLATFORM }
  const entry = typeof cc.consentWordingEntry === "function" ? cc.consentWordingEntry("platform_marketing_email_opt_in") : null
  const mktText = entry && typeof cc.renderConsentWording === "function" ? cc.renderConsentWording(entry, PLATFORM) : null
  const mkt = entry && mktText ? { key: entry.key, version: entry.version, text: mktText, state: "held", heldLabel: cc.CONSENT_WORDING_HELD_LABEL ?? null } : null
  const COOKIE: string = cc.SITE_CHOICES_COOKIE ?? ""

  let js: string, jsText = ""
  try { js = await bundle(); jsText = readFileSync(js, "utf8"); check("the real components bundled for the browser", true) }
  catch (e) { check("the real components bundled for the browser", false, String((e as Error)?.message ?? e).slice(0, 600)); return finish([]) }
  console.log(`  · bundled: ${(jsText.length / 1024).toFixed(0)} KB`)
  const tw = await import("@tailwindcss/node")
  const cssPath = join(ROOT, "app/globals.css")
  const compiler = await (tw as any).compile(readFileSync(cssPath, "utf8"), { base: dirname(cssPath), onDependency: () => {} })
  const candidates = new Set<string>(jsText.match(/[^\s"'`{}();,<>\\]+/g) ?? [])
  for (const t of jsText.match(/[^\s"'`\\]+\]/g) ?? []) if (t.includes("[")) candidates.add(t.slice(t.search(/[a-z!-]/i)))
  for (const probe of ["min-h-6", "text-muted-foreground", "md:grid-cols-3"]) candidates.add(probe) // probes: does the TREE's stylesheet compile them
  const css = compiler.build([...candidates])
  check("the tree's real stylesheet compiled (the min-h-6, text-muted-foreground and md:grid-cols-3 probes present)", /\.min-h-6\s*\{/.test(css) && /\.text-muted-foreground\s*\{/.test(css) && /md\\:grid-cols-3/.test(css), css.length)

  const ORIGIN = "http://ux.wave159y9.test"
  const pages: Record<string, string> = {}
  for (const s of SCENARIOS) {
    const data = JSON.stringify({ scenario: s.key, tenantBrand: TENANT_BRAND, agentName: AGENT_NAME, accent: ACCENT, mkt }).replace(/</g, "\\u003c")
    pages[s.key] = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${LABEL} · ${s.key} — component render</title><link rel="stylesheet" href="/__y9/y9.css">`
      + `<style>@font-face{font-family:"Geist Fallback";src:local("Arial"),local("Liberation Sans"),local("DejaVu Sans")}</style></head>`
      + `<body class="bg-background text-foreground"><p id="y9-banner" role="note" style="margin:0;padding:8px 16px;background:#4b1d6b;color:#fff;font:600 12px/1.4 system-ui,sans-serif;text-align:center">${BANNER} · ${LABEL.toUpperCase()} · ${s.who}</p>`
      + `<div id="y9-root"></div><script>window.__Y9 = ${data}</script><script src="/__y9/bundle.js"></script></body></html>`
  }
  const serve = (r: any) => {
    const u = new URL(r.request().url())
    if (u.pathname === "/__y9/y9.css") return r.fulfill({ status: 200, contentType: "text/css", body: css })
    if (u.pathname === "/__y9/bundle.js") return r.fulfill({ status: 200, contentType: "text/javascript", body: jsText })
    if (u.pathname.startsWith("/__y9/page/")) return r.fulfill({ status: 200, contentType: "text/html", body: pages[u.pathname.slice(11)] ?? "<p>missing</p>" })
    return r.fulfill({ status: 200, contentType: "text/html", body: `<p>${u.pathname}</p>` })
  }

  const { chromium } = await import("playwright")
  const browser = await chromium.launch()
  const shots: string[] = []
  let collisions = 0, sampled = 0
  try {
    // POSITIVE CONTROL for the contrast meter (black on white 21:1, a colour on itself 1:1)
    {
      const ctx = await browser.newContext(); await ctx.addInitScript(SHIM); const page = await ctx.newPage()
      await page.setContent(`<div style="background:#fff"><span id="k" style="color:#000">x</span><span id="s" style="color:#fff">x</span></div>`)
      const m = await page.evaluate(() => {
        const cv = document.createElement("canvas"); const cx = cv.getContext("2d") as CanvasRenderingContext2D
        const px = (c: string) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); return [...cx.getImageData(0, 0, 1, 1).data].slice(0, 3) }
        const lum = (c: number[]) => { const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
        const ratio = (p: number[], q: number[]) => { const [x, y] = [lum(p), lum(q)].sort((m1, m2) => m2 - m1); return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100 }
        return [ratio(px("#000"), px("#fff")), ratio(px("#fff"), px("#fff")), ratio(px("oklch(0.556 0 0)"), px("#fff"))]
      })
      check("POSITIVE CONTROL the contrast meter reads black on white as 21:1, a colour on itself as 1:1, and resolves an oklch colour", m[0] === 21 && m[1] === 1 && m[2] > 1 && m[2] < 21, m)
      await ctx.close()
    }
    for (const s of SCENARIOS) {
      console.log(`\n── ${s.key} (${s.who}) ──`)
      for (const [w, h] of WIDTHS) {
        const tag = `${LABEL} ${s.key} @${w}`
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: "reduce", timezoneId: "America/New_York" })
        await ctx.addInitScript(SHIM)
        const page = await ctx.newPage()
        const errors: string[] = []
        page.on("pageerror", (e: Error) => errors.push(e.message))
        await page.route("**/*", serve)
        await page.goto(`${ORIGIN}/__y9/page/${s.key}`)
        await page.waitForSelector("[data-consent-component]", { timeout: 15000 }).catch(() => errors.push("the consent component never rendered"))
        await page.waitForTimeout(300)

        // ── the cookie banner (first visit) ──
        const banner = page.locator('section[aria-labelledby="site-consent-title"]')
        const bannerShown = await banner.count() > 0 && await banner.isVisible()
        if (w === 1440 || w === 375) {
          const sizes = bannerShown ? await page.evaluate(() => ["Accept all", "Necessary only"].map((t) => { const b = [...document.querySelectorAll("section[aria-labelledby=site-consent-title] button")].find((x) => (x.textContent ?? "").trim() === t); const r = b?.getBoundingClientRect(); return r ? [Math.round(r.height), (b as HTMLElement).className] : null })) : null
          check(`${tag} — the cookie banner opens on a first visit; "Accept all" and "Necessary only" are the same size and style, at least 24 px tall`,
            bannerShown && !!sizes?.[0] && !!sizes?.[1] && sizes[0]![0] === sizes[1]![0] && sizes[0]![1] === sizes[1]![1] && (sizes[0]![0] as number) >= 24, sizes)
          if (bannerShown) {
            await banner.getByRole("button", { name: "Choose" }).click().catch(() => null)
            await page.waitForTimeout(150)
            const prefs = await page.evaluate(() => {
              const sec = document.querySelector("section[aria-labelledby=site-consent-title]") as HTMLElement
              const sw = [...sec.querySelectorAll("#site-consent-categories input[type=checkbox]")] as HTMLInputElement[]
              return { switches: sw.length, states: sw.map((x) => x.checked), retention: /keep/i.test(sec.innerText), embed: !!sec.querySelector('[data-consent-wording="cookie_embed_scope"]'), links: [...sec.querySelectorAll("a[href]")].map((x) => x.getAttribute("href")) }
            })
            // The panel starts from what is IN FORCE (159E1, owner 2026-12-04): a US visitor with no signal is under the notice default
            // (both on, which "Necessary only" turns off); the EU time zone and Global Privacy Control start off — checked below.
            check(`${tag} — "Choose" shows the two category switches as they are in force for a US visitor (the notice default), with the retention note, the embed-scope note and the privacy / terms / requests links`,
              prefs.switches === 2 && prefs.states.every((x) => x === true) && prefs.retention && prefs.embed && prefs.links.length >= 3, prefs)
            const bshot = join(OUT, `${LABEL}-${s.key}-${w}-cookie-banner.png`)
            await page.screenshot({ path: bshot }); shots.push(bshot)
          }
        }
        if (bannerShown) {
          await banner.getByRole("button", { name: "Necessary only" }).click().catch(() => null)
          await page.waitForTimeout(200)
          if (w === 1440) {
            const after = await page.evaluate((name: string) => ({ open: !!document.querySelector("section[aria-labelledby=site-consent-title]"), cookie: !!name && document.cookie.includes(`${name}=`) }), COOKIE)
            check(`${tag} — "Necessary only" is saved (the choices cookie is written) and the banner closes`, !after.open && after.cookie, after)
          }
        }

        // ── the consent component ──
        const f = await measure(page)
        const fileTop = join(OUT, `${LABEL}-${s.key}-${w}.png`)
        await page.evaluate(() => window.scrollTo(0, 0))
        await page.screenshot({ path: fileTop, fullPage: true }); shots.push(fileTop)
        const comp = page.locator("[data-consent-component]").first()
        if (await comp.count()) { const cshot = join(OUT, `${LABEL}-${s.key}-${w}-consent.png`); await comp.scrollIntoViewIfNeeded().catch(() => null); await comp.screenshot({ path: cshot }).catch(() => null); shots.push(cshot) }
        check(`${tag} — rendered with no page error`, errors.length === 0, errors)
        check(`${tag} — no sideways scroll (scrollWidth ${f.sw} ≤ ${f.iw})`, f.sw <= f.iw, { sw: f.sw, iw: f.iw })
        check(`${tag} — the component is the two-box version (${cc.CONSENT_COMPONENT_VERSION}) with the boxes grouped under a legend`, f.version === cc.CONSENT_COMPONENT_VERSION && f.fieldset && f.a.present, { version: f.version, fieldset: f.fieldset })
        check(`${tag} — Box A and Box B are separate native checkboxes, both UNCHECKED, each with its own label`,
          f.a.present && f.b.present && f.a.type === "checkbox" && f.b.type === "checkbox" && f.a.id !== f.b.id && !f.a.checked && !f.b.checked && f.a.forOk && f.b.forOk && f.a.label.length > 40 && f.b.label.length > 40,
          { a: { id: f.a.id, checked: f.a.checked }, b: { id: f.b.id, checked: f.b.checked } })
        check(`${tag} — both boxes are readable: at least 12 px and at least 4.5:1 contrast (A ${f.a.fontPx}px ${f.a.contrast}:1 · B ${f.b.fontPx}px ${f.b.contrast}:1)`,
          f.a.present && f.b.present && f.a.fontPx >= 12 && f.b.fontPx >= 12 && f.a.contrast >= 4.5 && f.b.contrast >= 4.5, { a: [f.a.fontPx, f.a.contrast], b: [f.b.fontPx, f.b.contrast] })
        check(`${tag} — each box's target (its whole label) is at least 24×24 px (A ${f.a.w}×${f.a.h} · B ${f.b.w}×${f.b.h})`, f.a.present && f.b.present && f.a.w >= 24 && f.a.h >= 24 && f.b.w >= 24 && f.b.h >= 24)
        check(`${tag} — ONE sender: ${s.brand} names both boxes, and ${s.other} is named in neither`,
          f.sender === s.brand && f.a.label.includes(s.brand) && f.b.label.includes(s.brand) && !f.a.label.includes(s.other) && !f.b.label.includes(s.other), { sender: f.sender, a: f.a.label.slice(0, 160), b: f.b.label.slice(0, 160) })
        check(`${tag} — the marketing email is its own preference, unchecked, apart from Box A and Box B`, f.email.present && !f.email.checked && f.email.separate, f.email)
        const privacy = f.links.find((l) => /privacy/i.test(l.text)), terms = f.links.find((l) => /^terms$/i.test(l.text))
        check(`${tag} — the Privacy Notice and the Terms are linked beside the boxes, readable (at least 4.5:1)`, !!privacy?.href && !!terms?.href && privacy.contrast >= 4.5 && terms.contrast >= 4.5, f.links)
        check(`${tag} — the words carry the consent rule label`, f.counsel)
        if (s.key !== "home-value") check(`${tag} — an OPTIONAL phone field is on the form (never required), with the note that a phone number is not a marketing sign-up`, f.phone.present && !f.phone.required && f.phone.note, f.phone)
        check(`${tag} — no retired business name anywhere on the page`, retiredNamesIn(f.text).length === 0, retiredNamesIn(f.text))

        // ── the chat bubble never covers Box B ──
        if (s.launcher) {
          const bub = await bubbleOverBoxB(page)
          const bshot = join(OUT, `${LABEL}-${s.key}-${w}-box-b-under-the-bubble.png`)
          await page.screenshot({ path: bshot }); shots.push(bshot)
          if (bub.wouldCollide) { collisions++; sampled++ }
          check(`${tag} — with Box B scrolled under the bubble's corner, NOTHING on Box B is covered: every sampled point is the consent box (the bubble ${bub.hidden ? "stepped aside" : "stayed"})`,
            bub.hits.length > 0 && bub.hits.every((x) => x === "consent") && (!bub.wouldCollide || (bub.hidden && bub.state === "stepped-aside")), bub)
          if (bub.wouldCollide) check(`${tag} — POSITIVE CONTROL the sampler sees the bubble when it is forced visible over Box B`, bub.controlHits.includes("BUBBLE"), bub.controlHits)
          const away = await page.evaluate(async () => {
            const l = document.querySelector('button[aria-label^="Chat with"]') as HTMLElement | null
            const c = document.querySelector("[data-consent-component]")
            if (!l || !c) return null
            const se = document.scrollingElement as HTMLElement
            for (const y of [0, se.scrollHeight]) {
              window.scrollTo(0, y)
              await new Promise((r) => setTimeout(r, 350))
              const a = l.getBoundingClientRect(), b = c.getBoundingClientRect()
              const touching = a.left < b.right + 8 && b.left < a.right + 8 && a.top < b.bottom + 8 && b.top < a.bottom + 8
              if (!touching) return { y, visibility: getComputedStyle(l).visibility, state: l.getAttribute("data-chat-launcher") }
            }
            return { y: -1, visibility: "n/a", state: null }
          })
          check(`${tag} — the bubble comes back once the form is away (POSITIVE CONTROL: it is not simply gone)`, !!away && away.y >= 0 && away.visibility === "visible" && away.state !== "stepped-aside", away)
        }

        // ── interaction (desktop): the boxes are independent, by pointer and by keyboard ──
        if (w === 1440 && f.a.id && f.b.id) {
          await page.evaluate(() => window.scrollTo(0, 0))
          const okB = await page.locator(`[id="${f.b.id}"]`).check({ timeout: 4000 }).then(() => true).catch((e: Error) => String(e.message).split("\n")[0])
          await page.locator(`[id="${f.a.id}"]`).focus()
          await page.keyboard.press("Space")
          await page.waitForTimeout(100)
          const st = await page.evaluate((ids: string[]) => ids.map((id) => (document.getElementById(id) as HTMLInputElement | null)?.checked ?? null), [f.a.id, f.b.id])
          check(`${tag} — Box B ticks by pointer without touching Box A, and Box A ticks by keyboard (Space)`, okB === true && st[0] === true && st[1] === true, { okB, st })
        }
        await ctx.close()
      }
    }
    // Global Privacy Control: a browser that sends it is told it is honored (and one that does not, is not)
    {
      const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, timezoneId: "America/New_York" })
      await ctx.addInitScript(SHIM)
      await ctx.addInitScript("Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true, configurable: true })")
      const page = await ctx.newPage()
      await page.route("**/*", serve)
      await page.goto(`${ORIGIN}/__y9/page/profile`)
      await page.waitForSelector("[data-consent-component]", { timeout: 15000 }).catch(() => null)
      await page.waitForTimeout(300)
      const switchesAfterChoose = async (p: any) => {
        await p.locator('section[aria-labelledby="site-consent-title"]').getByRole("button", { name: "Choose" }).click({ timeout: 3000 }).catch(() => null)
        await p.waitForTimeout(150)
        return p.evaluate(() => ([...document.querySelectorAll("#site-consent-categories input[type=checkbox]")] as HTMLInputElement[]).map((x) => x.checked))
      }
      const gpc = await page.evaluate(() => !!document.querySelector("[data-gpc-honored]"))
      const gpcSwitches = await switchesAfterChoose(page)
      const gshot = join(OUT, `${LABEL}-profile-375-cookie-banner-gpc.png`)
      await page.screenshot({ path: gshot }); shots.push(gshot)
      await ctx.close()
      const ctx2 = await browser.newContext({ viewport: { width: 375, height: 812 }, timezoneId: "America/New_York" })
      await ctx2.addInitScript(SHIM)
      const p2 = await ctx2.newPage(); await p2.route("**/*", serve); await p2.goto(`${ORIGIN}/__y9/page/profile`)
      await p2.waitForSelector("[data-consent-component]", { timeout: 15000 }).catch(() => null); await p2.waitForTimeout(300)
      const noGpc = await p2.evaluate(() => !!document.querySelector("[data-gpc-honored]"))
      await ctx2.close()
      check(`${LABEL} profile @375 — a browser sending Global Privacy Control is told the signal is honored and both switches start OFF (POSITIVE CONTROL: without it, no such note)`,
        gpc && !noGpc && gpcSwitches.length === 2 && gpcSwitches.every((x: boolean) => x === false), { gpc, noGpc, gpcSwitches })
      const ctx3 = await browser.newContext({ viewport: { width: 375, height: 812 }, timezoneId: "Europe/Berlin" })
      await ctx3.addInitScript(SHIM)
      const p3 = await ctx3.newPage(); await p3.route("**/*", serve); await p3.goto(`${ORIGIN}/__y9/page/profile`)
      await p3.waitForSelector("[data-consent-component]", { timeout: 15000 }).catch(() => null); await p3.waitForTimeout(300)
      const euSwitches = await switchesAfterChoose(p3)
      const eshot = join(OUT, `${LABEL}-profile-375-cookie-banner-eu.png`)
      await p3.screenshot({ path: eshot }); shots.push(eshot)
      await ctx3.close()
      check(`${LABEL} profile @375 — a visitor in an opt-in (EU) time zone sees both switches OFF until they choose (nothing pre-ticked)`, euSwitches.length === 2 && euSwitches.every((x: boolean) => x === false), euSwitches)
    }
  } finally { await browser.close() }
  check(`${LABEL} — the bubble WOULD have covered Box B at ${collisions} of ${WIDTHS.length} widths (the step-aside check is not vacuous)`, collisions >= 1 && sampled === collisions, { collisions })
  finish(shots)
}

function finish(shots: string[]) {
  console.log(`\n  · ${shots.length} screenshots → ${OUT} (${LABEL}-<scenario>-<width>[-consent|-box-b-under-the-bubble|-cookie-banner].png)`)
  console.log(`\nNOT RUN (said plainly): Next.js; the server pages around the forms (the profile layout is a replica its drift check holds);
a session; the database; the chat iframe; any submit (the server doors are judged by scripts/wave159-y9-guard.ts); the home-value
valuation step (the component is rendered alone with that door's props); a screen reader (labels and roles are checked, not read
aloud); forced-colors and 200% zoom.`)
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) console.log("FAILED:\n  - " + fails.join("\n  - "))
  console.log(failed === 0 ? "WAVE159_Y9_RENDER_PASS" : "WAVE159_Y9_RENDER_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_Y9_RENDER_FAIL`); process.exit(1) })
