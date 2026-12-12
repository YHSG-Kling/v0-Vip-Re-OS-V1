/**
 * WAVE 158 · LANE 158K — T55 ("mobile and keyboard journey completes primary tasks"), the RENDERED half.
 *
 * WHAT IS RENDERED (and what is not — say it plainly):
 *   The REAL shell components — app/components/layout/sidebar.tsx Sidebar and mobile-bottom-nav.tsx MobileBottomNav —
 *   fed the REAL navigation (app/config/navigation-config.ts getNavigationForRole → scopeNavigation) per persona, inside the
 *   shell's own layout classes and office-scope notice markup (copied from app/components/layout/app-shell.tsx, because the
 *   AppShell itself needs a signed-in session, SWR and the badge route), with the REAL TodaysFocusCard and SurfaceState as
 *   page content. Server-rendered with react-dom/server; styled by the REAL app/globals.css compiled with the installed
 *   Tailwind v4 (@tailwindcss/node). No Next.js server, no database, no session, no client hydration: menus that expand on
 *   click, the command palette, SWR badges and page bodies behind each link are NOT RUN. Each journey ends when its link is
 *   reached by keyboard and followed (Enter → the browser requests the link's href, answered here by a stub page).
 *
 * PASSES, per persona:
 *   NARROW  360×740 (a phone): no sideways scroll; the mobile bottom bar is shown; every bottom-bar link and every
 *           primary action is at least 44 px tall; screenshot.
 *   KEYBOARD 1280×800, Tab only: each journey's link takes focus within the tab budget, shows a visible focus indicator
 *           (computed outline or box-shadow differs from the unfocused state), and Enter follows it; screenshot.
 *
 * Writes ONLY under W158K_ARTIFACTS (default: os.tmpdir()/wave158-k-ux) — never inside the repository.
 * Run: PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/wave158-k-journeys.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, dirname } from "node:path"
import { tmpdir } from "node:os"

const ROOT = process.env.W158K_ROOT || process.cwd()
const OUT = process.env.W158K_ARTIFACTS || join(tmpdir(), "wave158-k-ux")
mkdirSync(OUT, { recursive: true })
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail).slice(0, 500)}`}`) }
}

const G = globalThis as any
G.__W158KJ = { React: null as any, pathname: "/" }
const S = "globalThis.__W158KJ"
const STUBS: Record<string, string> = {
  "server-only": "export{}",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/navigation": `export const usePathname = () => ${S}.pathname; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} }); export const useSearchParams = () => new URLSearchParams()`,
  "@/app/actions/brief-audio": "export const generateBriefAudio = async () => ({ success: false, error: 'stub' })",
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    if (spec.startsWith("@/components/")) { const a = aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`); if (a) return next(pathToFileURL(a).href, ctx) }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? next(pathToFileURL(a).href, ctx) : next(spec, ctx)
  },
})
const load = (p: string) => import(pathToFileURL(join(ROOT, p)).href)

type Persona = { key: string; who: string; roles: string[]; scope: any; path: string; journeys: Array<{ name: string; href: string }>; content: "focus" | "held" | "portal" }
const PERSONAS: Persona[] = [
  { key: "platform", who: "platform staff (cross-tenant health, aggregate)", roles: ["superadmin"], scope: null, path: "/dashboard/superadmin/platform", content: "held",
    journeys: [{ name: "open tenant health", href: "/dashboard/superadmin/brokerages" }, { name: "open observability", href: "/dashboard/superadmin/observability" }] },
  { key: "tenant-owner", who: "tenant owner (every office)", roles: ["admin"], scope: { kind: "tenant", narrowed: false, officeCount: 2 }, path: "/dashboard/admin", content: "focus",
    journeys: [{ name: "open office locations", href: "/dashboard/admin/locations" }, { name: "act on the outcome card's judgment item", href: "/dashboard/admin/command-center" }] },
  { key: "office-broker", who: "office broker (one office)", roles: ["admin"], scope: { kind: "offices", narrowed: true, officeCount: 1 }, path: "/dashboard/admin", content: "focus",
    journeys: [{ name: "read why the view is narrowed and open Settings → Offices", href: "/dashboard/settings/offices" }, { name: "act on the outcome card's judgment item", href: "/dashboard/admin/command-center" }] },
  { key: "team-lead", who: "team lead (their team)", roles: ["team_lead"], scope: null, path: "/dashboard", content: "focus",
    journeys: [{ name: "open the CRM", href: "/crm" }, { name: "act on the outcome card's judgment item", href: "/dashboard/admin/command-center" }] },
  { key: "staff-tc", who: "staff — transaction coordinator (delegated work)", roles: ["tc"], scope: null, path: "/dashboard", content: "focus",
    journeys: [{ name: "act on the outcome card's judgment item", href: "/dashboard/admin/command-center" }] },
  { key: "agent", who: "agent (their own cases)", roles: ["agent"], scope: null, path: "/dashboard", content: "focus",
    journeys: [{ name: "open the CRM", href: "/crm" }, { name: "act on the outcome card's judgment item", href: "/dashboard/admin/command-center" }] },
  { key: "customer", who: "customer (their own portal)", roles: ["contact"], scope: null, path: "/portal", content: "portal",
    journeys: [] },
]

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__W158KJ.React = React
  const nav = await load("app/config/navigation-config.ts")
  const { Sidebar } = await load("app/components/layout/sidebar.tsx")
  const { MobileBottomNav } = await load("app/components/layout/mobile-bottom-nav.tsx")
  const { TodaysFocusCard } = await load("app/components/shell/todays-focus-card.tsx")
  const { SurfaceState } = await load("app/components/shared/role-gate-notice.tsx")
  const h = React.createElement
  const brief = {
    userId: "u", userType: "agent", brokerageId: "b", briefingDate: "2026-01-02", summary: "Two things need you today.", generatedAt: "2026-01-02T00:00:00Z",
    priorities: [
      { id: "pending-approvals", title: "3 approvals are waiting", body: "Each needs your yes or no.", severity: "high", ctas: [{ label: "Review approvals", href: "/dashboard/admin/command-center" }] },
      { id: "stuck-deal-1", title: "12 Oak St has not moved in 6 days", body: "Inspection report missing.", severity: "medium", ctas: [{ label: "Open the deal", href: "/transactions/1" }] },
      { id: "draft-1", title: "Follow-ups drafted for 4 buyers", body: "Ready for your review.", severity: "low", manager: "campaign_orchestrator", ctas: [{ label: "Review drafts", href: "/crm" }] },
    ],
    metrics: [{ label: "Active deals", value: 7, href: "/transactions" }, { label: "Contribution margin YTD (ledger)", value: "$41,000", lens: "value" }],
  }

  // Compile the REAL stylesheet with the installed Tailwind v4, against the classes the rendered pages use.
  const tw = await import("@tailwindcss/node")
  const cssPath = join(ROOT, "app/globals.css")
  const compiler = await (tw as any).compile(readFileSync(cssPath, "utf8"), { base: dirname(cssPath), onDependency: () => {} })

  const pages: Record<string, string> = {}
  const allClasses = new Set<string>()
  for (const p of PERSONAS) {
    G.__W158KJ.pathname = p.path
    const { navigation, notice } = nav.scopeNavigation(nav.getNavigationForRole(p.roles), p.scope)
    const userContext = { userId: "u", email: "u@example.test", roles: p.roles, brokerageId: "b" }
    const content = p.content === "focus" ? h(TodaysFocusCard, { brief })
      : p.content === "held" ? h(SurfaceState, { kind: "held", title: "Cross-tenant health is shown as totals only", detail: "No customer's private records are listed here.", next: { label: "Open tenant health", href: "/dashboard/superadmin/brokerages" } })
      : h(SurfaceState, { kind: "empty", title: "No documents to sign yet", detail: "Your agent will send them here.", next: { label: "Message your agent", href: "/portal/messages" } })
    const body = h("div", { className: "flex h-screen bg-gray-50" },
      h("div", { className: "hidden lg:flex w-64 border-r border-gray-200 bg-white" }, h(Sidebar, { navigation, userContext, badgeCounts: {} })),
      h("div", { className: "flex-1 flex flex-col overflow-hidden" },
        notice ? h("p", { role: "status", "data-testid": "office-scope-notice", className: "border-b border-border bg-muted px-4 py-2 text-sm text-foreground" }, notice, " ", h("a", { href: nav.OFFICE_ACCESS_HREF, className: "inline-flex min-h-touch items-center font-medium text-primary underline underline-offset-2" }, "Offices and access")) : null,
        h("main", { className: "flex-1 overflow-auto pb-20 lg:pb-0 bg-white" }, h("div", { className: "p-4" }, content)),
        h("div", { className: "lg:hidden fixed bottom-0 left-0 right-0 border-t border-gray-200 bg-white" }, h(MobileBottomNav, { items: navigation.mobileBottomNav }))))
    const markup = renderToStaticMarkup(body)
    for (const m of markup.matchAll(/class="([^"]*)"/g)) for (const c of m[1].split(/\s+/)) if (c) allClasses.add(c)
    pages[p.key] = markup
  }
  const css = compiler.build([...allClasses])
  writeFileSync(join(OUT, "shell.css"), css)
  for (const [k, markup] of Object.entries(pages)) writeFileSync(join(OUT, `${k}.html`), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${k}</title><link rel="stylesheet" href="shell.css"></head><body>${markup}</body></html>`)
  console.log(`  · rendered ${Object.keys(pages).length} persona pages; ${allClasses.size} classes; ${css.length} bytes of compiled CSS → ${OUT}`)
  check("T55 the real stylesheet compiled and carries the lane's tokens (min-h-touch → 44px, text-held)", /\.min-h-touch\s*\{[^}]*min-height:\s*var\(--(?:spacing-touch|touch-target)\)/.test(css) && /\.text-held\s*\{[^}]*hsl\(var\(--held\)\)/.test(css) && /--touch-target:\s*44px/.test(css), css.slice(0, 200))

  // Pages are served from a stub origin so the shell's absolute hrefs resolve; every other path answers "reached".
  const ORIGIN = "http://ux.wave158k.test"
  const serve = (r: any) => {
    const u = new URL(r.request().url())
    if (u.pathname.startsWith("/__k/")) { const f = join(OUT, u.pathname.slice(5)); return existsSync(f) ? r.fulfill({ status: 200, contentType: f.endsWith(".css") ? "text/css" : "text/html", body: readFileSync(f) }) : r.fulfill({ status: 404, body: "" }) }
    return r.fulfill({ status: 200, contentType: "text/html", body: `<title>reached</title><p id="reached">${u.pathname}</p>` })
  }
  const { chromium } = await import("playwright")
  const browser = await chromium.launch({ headless: true })
  try {
    for (const p of PERSONAS) {
      console.log(`\n── ${p.who} ──`)
      const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })
      const page = await ctx.newPage()
      await page.route("**/*", serve)
      const base = `${ORIGIN}/__k/${p.key}.html`
      await page.goto(base)
      const narrow = await page.evaluate(() => {
        const se = document.scrollingElement as HTMLElement
        const bar = document.querySelector('nav[aria-label="Mobile"]') as HTMLElement | null
        const links = bar ? [...bar.querySelectorAll("a")].map((a) => ({ t: a.textContent?.trim(), h: Math.round(a.getBoundingClientRect().height) })) : []
        const ctas = [...document.querySelectorAll("main a")].filter((a) => (a as HTMLElement).offsetParent !== null).map((a) => ({ t: a.textContent?.trim(), h: Math.round(a.getBoundingClientRect().height) }))
        const notice = document.querySelector('[data-testid="office-scope-notice"]')
        return { sw: se.scrollWidth, iw: window.innerWidth, barShown: !!bar && bar.getBoundingClientRect().height > 0, links, ctas, notice: notice?.textContent ?? null, sidebarHidden: getComputedStyle(document.querySelector(".w-64") as Element).display === "none" }
      })
      await page.screenshot({ path: join(OUT, `${p.key}-narrow-360.png`), fullPage: true })
      check(`T55 NARROW ${p.key} — no sideways scroll at 360 px (scrollWidth ${narrow.sw} ≤ ${narrow.iw})`, narrow.sw <= narrow.iw, narrow.sw)
      check(`T55 NARROW ${p.key} — the bottom bar replaces the sidebar on a phone`, narrow.barShown && narrow.sidebarHidden && narrow.links.length > 0, { bar: narrow.barShown, sidebarHidden: narrow.sidebarHidden, links: narrow.links.length })
      check(`T55 NARROW ${p.key} — every bottom-bar link is at least 44 px tall`, narrow.links.every((l) => l.h >= 44), narrow.links.filter((l) => l.h < 44))
      const shortCtas = narrow.ctas.filter((c) => c.h < 44)
      check(`T55 NARROW ${p.key} — every visible action in the page body is at least 44 px tall`, shortCtas.length === 0, shortCtas)
      if (p.key === "office-broker") check("T55 NARROW office-broker — the narrowed view says so and names Settings → Offices", /one office/.test(narrow.notice ?? "") && /Settings → Offices/.test(narrow.notice ?? ""), narrow.notice)
      if (p.key === "tenant-owner") check("T55 NARROW tenant-owner — no narrowing notice for the all-office view", narrow.notice === null)
      await ctx.close()

      // KEYBOARD — desktop width, Tab only.
      const kctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
      const kpage = await kctx.newPage()
      await kpage.route("**/*", serve)
      const sidebarHrefs = await (async () => { await kpage.goto(base); return kpage.evaluate(() => [...document.querySelectorAll(".w-64 a")].map((a) => a.getAttribute("href"))) })()
      if (p.key === "office-broker") check("T55 KEYBOARD office-broker — Office Locations is ABSENT from the menu (not a dead link)", !sidebarHrefs.includes("/dashboard/admin/locations"), sidebarHrefs.filter((x) => /locations/.test(String(x))))
      if (p.key === "tenant-owner") check("T55 KEYBOARD tenant-owner — POSITIVE CONTROL: Office Locations is in the owner's menu", sidebarHrefs.includes("/dashboard/admin/locations"))
      if (p.key === "platform") check("T55 KEYBOARD platform — the platform menu reaches no customer-private page (/crm, /portal)", !sidebarHrefs.some((x) => /^\/(crm|portal)(\/|$)/.test(String(x))), sidebarHrefs)
      for (const j of p.journeys) {
        await kpage.goto(base)
        let found = -1, indicator = false
        const budget = 120
        for (let i = 0; i < budget; i++) {
          await kpage.keyboard.press("Tab")
          const st = await kpage.evaluate(() => { const a = document.activeElement as HTMLElement | null; if (!a || a === document.body) return null; const cs = getComputedStyle(a); return { href: a.getAttribute("href"), outline: `${cs.outlineStyle} ${cs.outlineWidth}`, shadow: cs.boxShadow } })
          if (st && st.href === j.href) { found = i + 1; indicator = (st.outline !== "none 0px" && !/^none/.test(st.outline)) || (!!st.shadow && st.shadow !== "none"); break }
        }
        if (found > 0) await kpage.screenshot({ path: join(OUT, `${p.key}-keyboard-${j.href.replace(/[^a-z0-9]+/gi, "-")}.png`) })
        check(`T55 KEYBOARD ${p.key} — "${j.name}" takes focus by Tab alone (${found > 0 ? `${found} presses` : `not within ${budget}`})`, found > 0)
        check(`T55 KEYBOARD ${p.key} — "${j.name}" shows a visible focus indicator`, found > 0 && indicator)
        if (found > 0) {
          await Promise.all([kpage.waitForURL((u) => !u.pathname.startsWith("/__k/"), { timeout: 5000 }).catch(() => null), kpage.keyboard.press("Enter")])
          check(`T55 KEYBOARD ${p.key} — Enter follows "${j.name}" to ${j.href}`, kpage.url().endsWith(j.href), kpage.url())
        }
      }
      if (p.journeys.length === 0) console.log(`  · ${p.key}: NOT RUN — the customer portal's journeys (sign a document, message the agent) live behind a session and the portal layout; only its empty state and bottom bar were rendered here.`)
      await kctx.close()
    }
  } finally { await browser.close() }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE158_K_JOURNEYS_PASS" : "WAVE158_K_JOURNEYS_FAIL")
  if (failed) console.log("FAILED:\n  - " + fails.join("\n  - "))
  console.log(`
NOT RUN (said plainly): a running Next.js app; a signed-in session; client hydration (expanding menu groups, the command
palette, SWR badge counts, the AppShell itself); the pages behind each link; screen-reader output; real tenant data.
Screenshots and the rendered HTML are in ${OUT}.`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE158_K_JOURNEYS_FAIL`); process.exit(1) })
