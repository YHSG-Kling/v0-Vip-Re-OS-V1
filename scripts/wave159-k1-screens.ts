/**
 * WAVE 159 · LANE 159K1 — BEFORE / AFTER screenshots of the shell and the Command Center (the scripts/wave158-k-journeys.ts
 * pattern, extended to two trees and three widths).
 *
 * WHAT IS RENDERED (say it plainly): a COMPONENT RENDER, NOT A LIVE APP. The REAL shell components — layout/sidebar.tsx
 * Sidebar, layout/header.tsx Header (inside the real ShellProvider), layout/mobile-bottom-nav.tsx MobileBottomNav — fed the
 * REAL navigation (navigation-config getNavigationForRole → scopeNavigation) per persona, inside the shell's layout classes
 * (copied from each tree's app-shell.tsx, because the AppShell itself needs a session, SWR and the badge route), with the REAL
 * page components as content: command-center/exceptions-first-panel.tsx ExceptionsFirstPanel (+ the real ScopeSwitcher where
 * the persona has an office filter) and shell/todays-focus-card.tsx TodaysFocusCard. Server-rendered with react-dom/server,
 * styled by each tree's REAL app/globals.css compiled with the installed Tailwind v4. The header's search box, user menu and
 * notification bell are STUBBED to inert placeholders in both trees (they need a browser session). All data is clearly fake.
 * No Next.js server, no database, no hydration: nothing here was run against the live app.
 *
 * BEFORE = the wave's base tree (W159K1_BASE); AFTER = this tree. Widths 1440 / 834 / 390. Writes ONLY under W159K1_SHOTS
 * (default os.tmpdir()/wave159-k1-ux) — never inside the repository.
 *
 * Run: W159K1_BASE=<base tree> W159K1_SHOTS=<dir> PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers \
 *      NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-k1-screens.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, dirname } from "node:path"
import { tmpdir } from "node:os"

const AFTER_ROOT = process.cwd()
const BEFORE_ROOT = process.env.W159K1_BASE || ""
const OUT = process.env.W159K1_SHOTS || join(tmpdir(), "wave159-k1-ux")
mkdirSync(OUT, { recursive: true })
const LABEL = "Component render, not a live app"

const G = globalThis as any
G.__K1S = { React: null as any, pathname: "/" }
const S = "globalThis.__K1S"
const STUBS: Record<string, string> = {
  "server-only": "export{}",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/navigation": `export const usePathname = () => ${S}.pathname; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams()`,
  "@/app/actions/brief-audio": "export const generateBriefAudio = async () => ({ success: false, error: 'stub' })",
  // The header's three session-bound widgets — inert placeholders (said in the header comment and on every page's label).
  "./global-search": `export function GlobalSearch() { const R = ${S}.React; return R.createElement('div', { className: 'flex h-10 w-full items-center rounded-xl border border-border bg-card px-3 text-sm text-muted-foreground' }, 'Search… (placeholder)') }`,
  "./user-menu": `export function UserMenu() { const R = ${S}.React; return R.createElement('span', { className: 'inline-flex h-9 w-9 items-center justify-center rounded-full bg-muted text-xs font-semibold text-foreground', 'aria-label': 'Account menu (placeholder)' }, 'FA') }`,
  "@/app/components/notifications/notification-bell": `export function NotificationBell() { const R = ${S}.React; return R.createElement('span', { className: 'inline-flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground', 'aria-label': 'Notifications (placeholder)' }, '•') }`,
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const rootOf = (parent: string | undefined) => (BEFORE_ROOT && parent && parent.startsWith(pathToFileURL(BEFORE_ROOT).href) ? BEFORE_ROOT : AFTER_ROOT)
function aliasPath(root: string, rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(root, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined && (!spec.startsWith("./") || /components\/layout\/header\.tsx$/.test(ctx.parentURL ?? ""))) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    const root = rootOf(ctx.parentURL)
    if (spec.startsWith("@/components/")) { const a = aliasPath(root, `components/${spec.slice(13)}`) ?? aliasPath(root, `app/components/${spec.slice(13)}`); if (a) return next(pathToFileURL(a).href, ctx) }
    const a = spec.startsWith("@/") ? aliasPath(root, spec.slice(2)) : null
    return a ? next(pathToFileURL(a).href, ctx) : next(spec, ctx)
  },
})
const loadFrom = async (root: string, p: string): Promise<any> => { try { return await import(pathToFileURL(join(root, p)).href) } catch (e) { return { __err: String(e) } } }

// ── The personas: four Command Center role shapes, the platform's, the office broker's, and the agent home ─────────────
type Persona = { key: string; title: string; roles: string[]; scope: any; path: string; content: "focus" | "panel"; shape?: string; scopeLabel?: string; switcher?: "all" | "own-office" }
const PERSONAS: Persona[] = [
  { key: "agent-home", title: "Agent home — solo agent", roles: ["agent"], scope: null, path: "/dashboard/agent", content: "focus" },
  { key: "cc-solo", title: "Command Center — solo agent and assistant", roles: ["broker"], scope: { kind: "tenant", narrowed: false, officeCount: 1 }, path: "/dashboard/admin/command-center", content: "panel", shape: "solo", scopeLabel: "Your book" },
  { key: "cc-team", title: "Command Center — team leader", roles: ["team_lead"], scope: { kind: "teams", narrowed: true }, path: "/dashboard/admin/command-center", content: "panel", shape: "team", scopeLabel: "My team" },
  { key: "cc-brokerage", title: "Command Center — brokerage with office staff", roles: ["broker"], scope: { kind: "tenant", narrowed: false, officeCount: 1 }, path: "/dashboard/admin/command-center", content: "panel", shape: "brokerage", scopeLabel: "Brokerage — all locations" },
  { key: "cc-multi-office-owner", title: "Command Center — multi-office owner with office filter", roles: ["admin"], scope: { kind: "tenant", narrowed: false, officeCount: 3 }, path: "/dashboard/admin/command-center", content: "panel", shape: "multi_office_owner", scopeLabel: "Brokerage — all locations", switcher: "all" },
  { key: "cc-office-broker", title: "Command Center — office broker (one office)", roles: ["admin"], scope: { kind: "offices", narrowed: true, officeCount: 1 }, path: "/dashboard/admin/command-center", content: "panel", shape: "office_broker", scopeLabel: "This location", switcher: "own-office" },
  { key: "platform", title: "Platform staff", roles: ["superadmin"], scope: null, path: "/dashboard/admin/command-center", content: "panel", shape: "platform", scopeLabel: "Every brokerage (totals)" },
]
const WIDTHS = [{ w: 1440, h: 900 }, { w: 834, h: 1112 }, { w: 390, h: 844 }]

const NOW = new Date("2026-03-04T12:00:00Z")
const FAKE_VIEW = {
  headline: "", scope: "brokerage",
  activity: { status: "counted", total: 48, windowStart: "2026-03-03T12:00:00Z", windowEnd: "2026-03-04T12:00:00Z", windowSource: "last_visit", denominator: "governed actions", buckets: [], unbucketed: 0, blindSpots: [] },
  exceptions: [
    { rank: 1, key: "t1", category: "transaction_at_risk", severity: "critical", title: "123 Example St (fake) — closing at risk", why: "The appraisal came in low and the buyer's lender has not answered in 3 days.", count: 1, exposureCents: 1_250_000, oldestAt: "2026-03-02T12:00:00Z", evidence: { table: "x", filter: "x", count: 1, via: "x" }, door: { label: "Open the deal", href: "/dashboard/transactions" } },
    { rank: 2, key: "h1", category: "human_intervention", severity: "high", title: "Fake Seller asked to change the list price", why: "A price change needs the listing agent's approval before it is sent.", count: 1, exposureCents: null, oldestAt: "2026-03-04T06:00:00Z", evidence: { table: "x", filter: "x", count: 1, via: "x" }, door: { label: "Decide now", href: "/dashboard/approvals" } },
    { rank: 3, key: "c1", category: "compliance_approval", severity: "high", title: "Open-house flyer waiting for review", why: "The Compliance Officer flagged the flyer's wording for a person's review.", count: 1, exposureCents: null, oldestAt: "2026-03-04T09:00:00Z", evidence: { table: "x", filter: "x", count: 1, via: "x" }, door: { label: "Review compliance", href: "/dashboard/admin/compliance-ledger" } },
    { rank: 4, key: "a1", category: "campaign_overspend", severity: "medium", title: "Spring farm postcards over budget", why: "Spend is 20% over the weekly budget with two replies.", count: 1, exposureCents: 40_000, oldestAt: "2026-03-03T18:00:00Z", evidence: { table: "x", filter: "x", count: 1, via: "x" }, door: { label: "Review ad spend", href: "/dashboard/ads" } },
  ],
  categories: [] as any[],
  handledAutomatically: { total: 48, buckets: [{ key: "f", label: "Follow-ups sent", count: 31, byStatus: { executed: 30, failed: 1 } }, { key: "m", label: "Listing media refreshed", count: 17, byStatus: { completed: 17 } }], unbucketed: 0 },
}
const FAKE_BRIEF = {
  userId: "u", userType: "agent", brokerageId: "b", briefingDate: "2026-03-04", summary: "Two things need you today.", generatedAt: "2026-03-04T08:00:00Z",
  priorities: [
    { id: "pending-approvals", title: "3 approvals are waiting", body: "Two follow-ups and a price note are drafted for you.", severity: "high", manager: "campaign_orchestrator", ctas: [{ label: "Review approvals", href: "/dashboard/approvals" }] },
    { id: "stuck-deal-1", title: "123 Example St (fake) has not moved in 6 days", body: "The inspection report is missing.", severity: "medium", manager: "deal_coordinator", ctas: [{ label: "Open the deal", href: "/dashboard/transactions" }] },
    { id: "call-1", title: "Call Fake Buyer back", body: "She asked about the school district.", severity: "low" },
  ],
  metrics: [{ label: "Active deals", value: 7, href: "/dashboard/transactions" }, { label: "Contribution margin YTD (ledger)", value: "$41,000", lens: "value" }],
}
const OFFICES = [{ value: "all", label: "Whole brokerage" }, { value: "location:north", label: "Office — North (fake)" }, { value: "location:south", label: "Office — South (fake)" }, { value: "location:east", label: "Office — East (fake)" }]

/** Each tree's own shell layout classes (from its app-shell.tsx). */
const SHELL = {
  before: { root: "flex h-screen bg-white", rail: "hidden lg:flex w-64 border-r border-gray-200 bg-white", main: "flex-1 overflow-auto pb-20 lg:pb-0 bg-white", bar: "lg:hidden fixed bottom-0 left-0 right-0 border-t border-gray-200 bg-white" },
  after: { root: "flex h-screen bg-canvas", rail: "hidden lg:flex w-64 border-r border-sidebar-border bg-sidebar", main: "flex-1 overflow-auto pb-20 lg:pb-0 bg-canvas", bar: "lg:hidden fixed bottom-0 left-0 right-0 border-t border-border bg-card" },
}

async function renderTree(which: "before" | "after", root: string, React: any, renderToStaticMarkup: any) {
  const h = React.createElement
  const nav = await loadFrom(root, "app/config/navigation-config.ts")
  const { Sidebar } = await loadFrom(root, "app/components/layout/sidebar.tsx")
  const { Header } = await loadFrom(root, "app/components/layout/header.tsx")
  const { ShellProvider } = await loadFrom(root, "app/components/layout/shell-context.tsx")
  const { MobileBottomNav } = await loadFrom(root, "app/components/layout/mobile-bottom-nav.tsx")
  const { TodaysFocusCard } = await loadFrom(root, "app/components/shell/todays-focus-card.tsx")
  const EF = await loadFrom(root, "app/dashboard/admin/command-center/exceptions-first-panel.tsx")
  const { ScopeSwitcher } = await loadFrom(root, "app/dashboard/admin/command-center/scope-switcher.tsx")
  const pages: Record<string, string> = {}
  const classes = new Set<string>()
  for (const p of PERSONAS) {
    G.__K1S.pathname = p.path
    const { navigation, notice } = nav.scopeNavigation(nav.getNavigationForRole(p.roles), p.scope)
    const userContext = { userId: "u", email: "fake.person@example.test", roles: p.roles, brokerageId: "b", firstName: "Fake", lastName: "Person" }
    const options = p.switcher === "all" ? OFFICES : p.switcher === "own-office" ? (typeof EF.commandCenterScopeOptions === "function" ? EF.commandCenterScopeOptions(OFFICES, { kind: "offices", locationIds: ["north"], teamIds: [], userIds: [], agentIds: [] }) : OFFICES) : null
    const content = p.content === "focus"
      ? h(TodaysFocusCard, { brief: FAKE_BRIEF })
      : h("div", { className: "space-y-4" },
          options && ScopeSwitcher ? h(ScopeSwitcher, { label: p.scopeLabel, canSwitch: true, options, current: "all" }) : null,
          h(EF.ExceptionsFirstPanel, { view: FAKE_VIEW, shape: p.shape, scopeLabel: p.scopeLabel, now: NOW }))
    const L = SHELL[which]
    const body = h(ShellProvider, null,
      h("div", { className: L.root },
        h("div", { className: L.rail }, h(Sidebar, { navigation, userContext, badgeCounts: { pending_approvals: 3 } })),
        h("div", { className: "flex-1 flex flex-col overflow-hidden" },
          h(Header, { navigation, userContext, badgeCounts: { pending_approvals: 3, nav_scope: p.scope }, scope: p.scope }),
          notice ? h("p", { role: "status", className: "border-b border-border bg-muted px-4 py-2 text-sm text-foreground" }, notice) : null,
          h("main", { className: L.main }, h("div", { className: "p-4 sm:p-6" }, content)),
          h("div", { className: L.bar }, h(MobileBottomNav, { items: navigation.mobileBottomNav })))))
    let markup = ""
    try { markup = renderToStaticMarkup(body) } catch (e) { markup = `<p style="padding:24px;font:16px sans-serif">This tree could not render ${p.key}: ${String((e as Error).message).slice(0, 300)}</p>` }
    for (const m of markup.matchAll(/class="([^"]*)"/g)) for (const c of m[1].split(/\s+/)) if (c) classes.add(c)
    pages[p.key] = markup
  }
  const tw = await import("@tailwindcss/node")
  const cssPath = join(root, "app/globals.css")
  const compiler = await (tw as any).compile(readFileSync(cssPath, "utf8"), { base: dirname(cssPath), onDependency: () => {} })
  const css = compiler.build([...classes])
  const dir = join(OUT, which)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "shell.css"), css)
  const tag = which === "before" ? "BEFORE — wave base" : "AFTER — lane 159K1"
  for (const p of PERSONAS) {
    const badge = `<div style="position:fixed;right:8px;top:8px;z-index:9999;pointer-events:none;background:#fff8;border:1px solid #8888;border-radius:8px;padding:2px 8px;font:600 11px/1.6 system-ui,sans-serif;color:#333">${LABEL} · ${tag} · ${p.title}</div>`
    // The app's font (Inter, loaded by app/layout.tsx) is not rendered here — the nearest system sans-serif stands in.
    const font = `<style>body{font-family:Inter,ui-sans-serif,system-ui,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}</style>`
    writeFileSync(join(dir, `${p.key}.html`), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${p.title} — ${LABEL}</title><link rel="stylesheet" href="shell.css">${font}</head><body>${pages[p.key]}${badge}</body></html>`)
  }
  console.log(`  · ${which}: rendered ${PERSONAS.length} pages, ${classes.size} classes, ${css.length} bytes of CSS → ${dir}`)
}

async function main() {
  if (!BEFORE_ROOT || !existsSync(join(BEFORE_ROOT, "app/globals.css"))) { console.log("W159K1_BASE must name the base tree"); process.exit(2) }
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__K1S.React = React
  G.React = React
  await renderTree("before", BEFORE_ROOT, React, renderToStaticMarkup)
  await renderTree("after", AFTER_ROOT, React, renderToStaticMarkup)

  const ORIGIN = "http://ux.wave159k1.test"
  const serve = (r: any) => {
    const u = new URL(r.request().url())
    if (u.pathname.startsWith("/__k/")) { const f = join(OUT, u.pathname.slice(5)); return existsSync(f) ? r.fulfill({ status: 200, contentType: f.endsWith(".css") ? "text/css" : "text/html", body: readFileSync(f) }) : r.fulfill({ status: 404, body: "" }) }
    return r.fulfill({ status: 200, contentType: "text/html", body: "<title>reached</title>" })
  }
  const { chromium } = await import("playwright")
  const browser = await chromium.launch({ headless: true })
  const rows: string[] = []
  let shots = 0, overflow = 0
  try {
    for (const p of PERSONAS) for (const { w, h } of WIDTHS) for (const which of ["before", "after"] as const) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: w < 500, hasTouch: w < 500 })
      const page = await ctx.newPage()
      await page.route("**/*", serve)
      await page.goto(`${ORIGIN}/__k/${which}/${p.key}.html`)
      // Sideways scroll is measured on the FAITHFUL layout (the page, and the scrolling <main> inside the shell).
      const sw = await page.evaluate(() => { const m = document.querySelector("main") as HTMLElement | null; return Math.max((document.scrollingElement as HTMLElement).scrollWidth, m ? m.scrollWidth - m.clientWidth + window.innerWidth : 0) })
      // Then the screenshot unrolls the scrolling <main> so the whole page is captured; the rail keeps one viewport's height.
      await page.addStyleTag({ content: ".h-screen{height:auto!important;min-height:100vh}.flex-col.overflow-hidden,main.overflow-auto{overflow:visible!important}div.w-64{align-self:flex-start;height:100vh;overflow:hidden}" })
      const sh = await page.evaluate(() => (document.scrollingElement as HTMLElement).scrollHeight)
      const file = `${p.key}-${w}-${which}.png`
      let ok = false
      for (let attempt = 0; attempt < 3 && !ok; attempt++) {
        try { await page.screenshot({ path: join(OUT, file), fullPage: sh <= 12000, ...(sh > 12000 ? { clip: { x: 0, y: 0, width: w, height: 12000 } } : {}) }); ok = true }
        catch (e) { if (attempt === 2) console.log(`  ! ${file} (scrollHeight ${sh}): ${String((e as Error).message).split("\n")[0]}`); else await page.waitForTimeout(300) }
      }
      if (!ok) { await ctx.close(); continue }
      shots++
      if (sw > w) overflow++
      rows.push(`${p.key}\t${w}\t${which}\t${file}\tscrollWidth=${sw}${sw > w ? " (SIDEWAYS SCROLL)" : ""}`)
      await ctx.close()
    }
  } finally { await browser.close() }
  writeFileSync(join(OUT, "INDEX.tsv"), `# ${LABEL}. BEFORE = ${BEFORE_ROOT}; AFTER = ${AFTER_ROOT}. Fake data only.\npersona\twidth\ttree\tfile\tnote\n${rows.join("\n")}\n`)
  console.log(rows.join("\n"))
  console.log(`\n${shots} screenshots (${PERSONAS.length} route pairs × ${WIDTHS.length} widths × before/after) · ${overflow} with sideways scroll → ${OUT}`)
  console.log(`${LABEL}: the header's search, user menu and bell are placeholders; no live app, database or session was used.`)
}

main().catch((e) => { console.error(e); process.exit(1) })
