/**
 * WAVE 159 · ROUND Z · LANE ZC — screenshots of the unified Command Center (the scripts/wave159-k1-screens.ts pattern).
 *
 * WHAT IS RENDERED (said plainly): a COMPONENT RENDER, NOT A LIVE APP. The REAL shell (layout/sidebar.tsx Sidebar,
 * layout/header.tsx Header inside ShellProvider, layout/mobile-bottom-nav.tsx MobileBottomNav) fed the REAL navigation per
 * persona, around the REAL Command Center top: exceptions-first-panel.tsx ExceptionsFirstPanel with its workspaces strip
 * (navigation-config commandCenterWorkspaces + workspaceSignals) and the decision rail (command-center-client.tsx DecisionRail
 * inside DecisionQueueProvider, its authority from decisionRailFor — the same functions page.tsx calls). The board below the
 * panel (CommandCenterClient) is not drawn. Server-rendered with react-dom/server and styled by this tree's app/globals.css
 * compiled with the installed Tailwind v4. Server actions are stubbed to inert functions (nothing is called); the header's
 * search, user menu and bell are placeholders. Every name, address and number is fake.
 *
 * Fonts: next/font serves Geist and Newsreader in the app; here they are loaded from W159ZC_FONTS when that directory holds
 * geist.woff2 / newsreader-normal.woff2 / newsreader-italic.woff2, else the stated system fallbacks render.
 *
 * Writes ONLY under W159ZC_SHOTS (default os.tmpdir()/wave159-zc-ux) — never inside the repository.
 * Run: W159ZC_SHOTS=<dir> W159ZC_FONTS=<dir> PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers \
 *      NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-zc-screens.ts [personaKey…]
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, dirname } from "node:path"
import { tmpdir } from "node:os"

const ROOT = process.cwd()
const OUT = process.env.W159ZC_SHOTS || join(tmpdir(), "wave159-zc-ux")
const FONTS = process.env.W159ZC_FONTS || ""
const ONLY = process.argv.slice(2)
mkdirSync(OUT, { recursive: true })
const LABEL = "Component render, not a live app"

const G = globalThis as any
G.__ZCS = { React: null as any, pathname: "/dashboard/admin/command-center" }
const S = "globalThis.__ZCS"
const STUBS: Record<string, string> = {
  "server-only": "export{}",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/navigation": `export const usePathname = () => ${S}.pathname; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams()`,
  "./global-search": `export function GlobalSearch() { const R = ${S}.React; return R.createElement('div', { className: 'flex h-10 w-full items-center rounded-xl border border-border bg-card px-3 text-sm text-muted-foreground' }, 'Search… (placeholder)') }`,
  "./user-menu": `export function UserMenu() { const R = ${S}.React; return R.createElement('span', { className: 'inline-flex h-9 w-9 items-center justify-center rounded-full bg-muted text-xs font-semibold text-foreground', 'aria-label': 'Account menu (placeholder)' }, 'FP') }`,
  "@/app/components/notifications/notification-bell": `export function NotificationBell() { const R = ${S}.React; return R.createElement('span', { className: 'inline-flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground', 'aria-label': 'Notifications (placeholder)' }, '•') }`,
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
/** A server-action module, stubbed: every exported function becomes an inert async that refuses (nothing is called). */
function actionStub(file: string): string {
  const src = readFileSync(file, "utf8")
  const names = new Set<string>()
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "render stub" })`).join("\n") || "export {}"
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined && (!spec.startsWith("./") || /components\/layout\/header\.tsx$/.test(ctx.parentURL ?? ""))) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    if (spec.startsWith("@/app/actions/")) { const a = aliasPath(spec.slice(2)); if (a) return { url: dataUrl(actionStub(a)), shortCircuit: true } }
    if (spec.startsWith("@/components/")) { const a = aliasPath(`components/${spec.slice(13)}`) ?? aliasPath(`app/components/${spec.slice(13)}`); if (a) return next(pathToFileURL(a).href, ctx) }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? next(pathToFileURL(a).href, ctx) : next(spec, ctx)
  },
})

// ── Fake data (clearly fake; fixed instants, no wall clock) ───────────────────────────────────────────────────────────────
const NOW = new Date("2026-03-04T12:00:00Z")
const VIEW = {
  headline: "", scope: "brokerage",
  activity: { status: "counted", total: 48, windowStart: "2026-03-03T12:00:00Z", windowEnd: "2026-03-04T12:00:00Z", windowSource: "last_visit", denominator: "governed actions", buckets: [], unbucketed: 0, blindSpots: [] },
  exceptions: [
    { rank: 1, key: "t1", category: "transaction_at_risk", severity: "critical", title: "123 Example St (fake): closing at risk", why: "The appraisal came in low and the buyer's lender has not answered in 3 days.", count: 1, exposureCents: 1_250_000, oldestAt: "2026-03-02T12:00:00Z", evidence: { table: "x", filter: "x", count: 1, via: "x" }, door: { label: "Open the deal", href: "/dashboard/transactions" } },
    { rank: 2, key: "h1", category: "human_intervention", severity: "high", title: "Fake Seller asked to change the list price", why: "A price change needs the listing agent's approval before it is sent.", count: 1, exposureCents: null, oldestAt: "2026-03-04T06:00:00Z", evidence: { table: "x", filter: "x", count: 1, via: "x" }, door: { label: "Decide now", href: "/dashboard/approvals" } },
    { rank: 3, key: "c1", category: "compliance_approval", severity: "high", title: "Open-house flyer waiting for review", why: "The Compliance Officer flagged the flyer's wording for a person's review.", count: 1, exposureCents: null, oldestAt: "2026-03-04T09:00:00Z", evidence: { table: "x", filter: "x", count: 1, via: "x" }, door: { label: "Review compliance", href: "/dashboard/admin/compliance-ledger" } },
    { rank: 4, key: "a1", category: "campaign_overspend", severity: "medium", title: "Spring farm postcards over budget", why: "Spend is 20% over the weekly budget with two replies.", count: 1, exposureCents: 40_000, oldestAt: "2026-03-03T18:00:00Z", evidence: { table: "x", filter: "x", count: 1, via: "x" }, door: { label: "Review ad spend", href: "/dashboard/ads" } },
  ],
  categories: [] as any[],
  handledAutomatically: { total: 48, buckets: [{ key: "f", label: "Follow-ups sent", count: 31, byStatus: { executed: 30, failed: 1 } }, { key: "m", label: "Listing media refreshed", count: 17, byStatus: { completed: 17 } }], unbucketed: 0 },
}
const EMPTY_VIEW = { ...VIEW, exceptions: [] as any[], activity: { ...VIEW.activity, total: 12 }, handledAutomatically: { total: 12, buckets: [], unbucketed: 0 } }

const at = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString()
const ACTION = (o: Record<string, unknown>) => ({ brokerageId: "b-fake", status: "proposed", compliance: undefined, managedAgentSessionId: null, ...o })
const ACTIONS: any[] = [
  ACTION({ id: "a-msg", queue: "client_message", actionType: "client_message", managerKey: "deal_coordinator", managerLabel: "Deal Coordinator", proposedAt: at(30), ageHours: 30, slaLevel: "breached",
    rationale: "Why now: the inspection response is due Friday and the seller has not heard from us in four days. A short update now keeps the seller calm and the deadline met.",
    actionInput: { audience: "seller", channel: "email", subject: "Your inspection response is due Friday (fake)", body: "Hi Fake Seller,\n\nThe buyer's inspection report arrived. Two items need your decision by Friday: the roof flashing and the water heater. I have attached the repair quotes.\n\nTalk soon,\nFake Agent", confidence: 0.82 },
    compliance: { status: "cleared", findings: [] }, office: 1, team: true }),
  ACTION({ id: "a-rel", queue: "marketing", actionType: "approve_prelisting_delivery", managerKey: "listing_concierge", managerLabel: "Listing Concierge", proposedAt: at(14), ageHours: 14, slaLevel: "due",
    rationale: "The seller meets the agent tomorrow at 10:00. The presentation is ready, with three nearby sales and a pricing range for the seller to react to.",
    actionInput: { audience: "seller", release_deadline_at: new Date(NOW.getTime() + 20 * 3_600_000).toISOString(), title: "Pre-listing presentation: 48 Sample Ave (fake)" }, office: 1 }),
  ACTION({ id: "a-hold", queue: "held_send", actionType: "held_send", managerKey: "ai_isa", managerLabel: "AI ISA", proposedAt: at(80), ageHours: 80, slaLevel: "breached", status: "expired",
    rationale: "The buyer asked about weekend showings. The reply was held because the conversation had a newer message from the buyer.",
    actionInput: { channel: "sms", to: "Fake Buyer", body: "Hi Fake Buyer, Saturday at 11 works for 9 Placeholder Rd. Want me to book it?", expires_at: at(8), review_window_days: 3, proposed_by: "ai_isa" }, office: 2 }),
  ACTION({ id: "a-task", queue: "transaction_task", actionType: "transaction_task", managerKey: "deal_coordinator", managerLabel: "Deal Coordinator", proposedAt: at(3), ageHours: 3, slaLevel: "ok",
    rationale: "The lender has not confirmed the appraisal gap plan. Without it the financing contingency lapses in five days.",
    actionInput: { headline: "Financing contingency lapses in 5 days (fake)", detail: "Ask the lender for the appraisal-gap plan in writing.", severity: "high" }, office: 2, team: true }),
  ACTION({ id: "a-social", queue: "social", actionType: "publish_social_post", managerKey: "campaign_orchestrator", managerLabel: "Campaign Orchestrator", proposedAt: at(1), ageHours: 1, slaLevel: "ok",
    rationale: "Open house this Sunday. Posts announcing it two days ahead brought the most visitors in the last month.",
    actionInput: { platform: "instagram", caption: "Open house Sunday 1-3 PM at 48 Sample Ave (fake). Come see the new kitchen.", confidence: 0.64 },
    compliance: { status: "advisory", findings: ["The caption names no equal-housing statement; add it before posting."] }, office: 1 }),
]

type Persona = { key: string; title: string; userType: string; navRoles: string[]; platform: boolean; shape: string; scopeLabel: string; view: any; pick: (a: any) => boolean; leadDesk: boolean; setupPct: number | null }
const PERSONAS: Persona[] = [
  { key: "owner", title: "Broker owner, all offices", userType: "broker_owner", navRoles: ["broker_owner"], platform: false, shape: "multi_office_owner", scopeLabel: "Brokerage — all locations", view: VIEW, pick: () => true, leadDesk: true, setupPct: 82 },
  { key: "office-broker", title: "Office broker, one office", userType: "broker", navRoles: ["broker"], platform: false, shape: "office_broker", scopeLabel: "This location", view: VIEW, pick: (a) => a.office === 1, leadDesk: true, setupPct: null },
  { key: "team-lead", title: "Team lead", userType: "team_lead", navRoles: ["team_lead"], platform: false, shape: "team", scopeLabel: "My team", view: VIEW, pick: (a) => !!a.team, leadDesk: false, setupPct: null },
  { key: "compliance", title: "Compliance officer", userType: "compliance_officer", navRoles: ["compliance_officer"], platform: false, shape: "brokerage", scopeLabel: "Brokerage — all locations", view: VIEW, pick: () => true, leadDesk: false, setupPct: null },
  { key: "platform", title: "Platform staff", userType: "admin", navRoles: ["superadmin"], platform: true, shape: "platform", scopeLabel: "Platform — all brokerages", view: VIEW, pick: () => true, leadDesk: true, setupPct: null },
  { key: "owner-empty", title: "Broker owner, nothing waiting", userType: "broker_owner", navRoles: ["broker_owner"], platform: false, shape: "multi_office_owner", scopeLabel: "Brokerage — all locations", view: EMPTY_VIEW, pick: () => false, leadDesk: true, setupPct: null },
]
const WIDTHS = [{ w: 1440, h: 900 }, { w: 1280, h: 800 }, { w: 768, h: 1024 }, { w: 390, h: 844 }, { w: 360, h: 780 }]

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__ZCS.React = React
  G.React = React
  const h = React.createElement
  const load = (p: string) => import(pathToFileURL(join(ROOT, p)).href)
  const nav = await load("app/config/navigation-config.ts")
  const { toCanonicalRoles } = await load("lib/security/types.ts")
  const { Sidebar } = await load("app/components/layout/sidebar.tsx")
  const { Header } = await load("app/components/layout/header.tsx")
  const { ShellProvider } = await load("app/components/layout/shell-context.tsx")
  const { MobileBottomNav } = await load("app/components/layout/mobile-bottom-nav.tsx")
  const EF = await load("app/dashboard/admin/command-center/exceptions-first-panel.tsx")
  const CC = await load("app/dashboard/admin/command-center/command-center-client.tsx")

  const personas = PERSONAS.filter((p) => !ONLY.length || ONLY.includes(p.key))
  const pages: Record<string, string> = {}
  const classes = new Set<string>()
  for (const p of personas) {
    const roles = toCanonicalRoles(p.navRoles)
    const navigation = nav.getNavigationForRole(p.platform ? ["superadmin"] : roles)
    const actions = ACTIONS.filter(p.pick).map(({ office, team, ...a }) => a)
    const rail = EF.decisionRailFor({ actions, userType: p.userType, isPlatform: p.platform })
    const links = nav.commandCenterWorkspaces(nav.getNavigationForRole(roles), { leadDesk: p.leadDesk, platform: p.platform })
    const signals = EF.workspaceSignals({ actions: rail.actions, exceptions: p.view.exceptions, setupPct: p.setupPct })
    const workspaces = { tiles: links.offered.map((w: any) => ({ ...w, signal: signals[w.key] ?? null })), absent: links.absent, platform: p.platform }
    const railNode = h(CC.DecisionRail, { authority: rail.authority, heldSendTotals: null, autoHandled: EF.handledAutomaticallyFor(p.view) })
    const content = h(CC.DecisionQueueProvider, { initial: rail.actions, live: rail.authority.mode !== "platform" },
      h(EF.ExceptionsFirstPanel, { view: p.view, shape: p.shape, scopeLabel: p.scopeLabel, now: NOW, workspaces, rail: railNode }))
    const userContext = { userId: "u", email: "fake.person@example.test", roles, brokerageId: "b", firstName: "Fake", lastName: "Person" }
    const body = h(ShellProvider, null,
      h("div", { className: "flex h-screen bg-canvas" },
        h("div", { className: "hidden lg:flex w-64 border-r border-sidebar-border bg-sidebar" }, h(Sidebar, { navigation, userContext, badgeCounts: { pending_approvals: rail.actions.length } })),
        h("div", { className: "flex-1 flex flex-col overflow-hidden" },
          h(Header, { navigation, userContext, badgeCounts: { pending_approvals: rail.actions.length }, scope: null }),
          h("main", { className: "flex-1 overflow-auto pb-20 lg:pb-0 bg-canvas" }, h("div", { className: "mx-auto w-full max-w-[90rem] px-4 py-5 sm:px-6 lg:px-8 lg:py-8" }, content)),
          h("div", { className: "lg:hidden fixed bottom-0 left-0 right-0 border-t border-border bg-card" }, h(MobileBottomNav, { items: navigation.mobileBottomNav })))))
    let markup = ""
    try { markup = renderToStaticMarkup(body) } catch (e) { markup = `<p style="padding:24px;font:16px sans-serif">Could not render ${p.key}: ${String((e as Error).stack).slice(0, 900)}</p>` }
    for (const m of markup.matchAll(/class="([^"]*)"/g)) for (const c of m[1].split(/\s+/)) if (c) classes.add(c)
    pages[p.key] = markup
  }
  const tw = await import("@tailwindcss/node")
  const cssPath = join(ROOT, "app/globals.css")
  const compiler = await (tw as any).compile(readFileSync(cssPath, "utf8"), { base: dirname(cssPath), onDependency: () => {} })
  writeFileSync(join(OUT, "zc.css"), compiler.build([...classes]))
  const hasFonts = !!FONTS && ["geist.woff2", "newsreader-normal.woff2", "newsreader-italic.woff2"].every((f) => existsSync(join(FONTS, f)))
  const fontCss = hasFonts
    ? `<style>@font-face{font-family:"Geist";src:url(/__f/geist.woff2) format("woff2");font-weight:100 900}@font-face{font-family:"Newsreader";src:url(/__f/newsreader-normal.woff2) format("woff2");font-weight:200 800;font-style:normal}@font-face{font-family:"Newsreader";src:url(/__f/newsreader-italic.woff2) format("woff2");font-weight:200 800;font-style:italic}:root{--font-geist-sans:"Geist";--font-newsreader:"Newsreader"}</style>`
    : ""
  for (const p of personas) {
    const badge = `<div style="padding:2px 12px;background:#fff;border-bottom:1px dashed #999;font:600 11px/1.6 system-ui,sans-serif;color:#333">${LABEL} · ${p.title}</div>`
    writeFileSync(join(OUT, `${p.key}.html`), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${p.title} — ${LABEL}</title><link rel="stylesheet" href="zc.css">${fontCss}</head><body class="font-sans antialiased bg-background text-foreground">${badge}${pages[p.key]}</body></html>`)
  }
  console.log(`  · rendered ${personas.length} pages, ${classes.size} classes, fonts ${hasFonts ? "loaded" : "fallback"} → ${OUT}`)

  const ORIGIN = "http://ux.wave159zc.test"
  const serve = (r: any) => {
    const u = new URL(r.request().url())
    if (u.pathname.startsWith("/__f/") && hasFonts) { const f = join(FONTS, u.pathname.slice(5)); return existsSync(f) ? r.fulfill({ status: 200, contentType: "font/woff2", body: readFileSync(f) }) : r.fulfill({ status: 404, body: "" }) }
    if (u.pathname.startsWith("/__z/")) { const f = join(OUT, u.pathname.slice(5)); return existsSync(f) ? r.fulfill({ status: 200, contentType: f.endsWith(".css") ? "text/css" : "text/html", body: readFileSync(f) }) : r.fulfill({ status: 404, body: "" }) }
    return r.fulfill({ status: 404, body: "" })
  }
  const { chromium } = await import("playwright")
  const browser = await chromium.launch({ headless: true })
  const rows: string[] = []
  let overflow = 0
  try {
    for (const p of personas) for (const { w, h: vh } of WIDTHS) {
      const ctx = await browser.newContext({ viewport: { width: w, height: vh }, deviceScaleFactor: 1, isMobile: w < 500, hasTouch: w < 500 })
      const page = await ctx.newPage()
      await page.route("**/*", serve)
      await page.goto(`${ORIGIN}/__z/${p.key}.html`)
      await page.evaluate(() => (document as any).fonts?.ready)
      const sw = await page.evaluate(() => { const m = document.querySelector("main") as HTMLElement | null; return Math.max((document.scrollingElement as HTMLElement).scrollWidth, m ? m.scrollWidth - m.clientWidth + window.innerWidth : 0) })
      // Any visible element whose right edge passes the viewport (clipped content the scrollWidth reading can miss under
      // overflow:hidden). Decoration (aria-hidden — the focus panel's rings, drawn to bleed off its corner) is excluded.
      const clipped = await page.evaluate((vw: number) => [...document.querySelectorAll("main *")].filter((el) => { if (el.closest('[aria-hidden="true"]')) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.right > vw + 1 }).slice(0, 5).map((el) => `${el.tagName.toLowerCase()}.${String(el.getAttribute("class") ?? "").split(" ").slice(0, 3).join(".")}`), w)
      await page.addStyleTag({ content: ".h-screen{height:auto!important;min-height:100vh}.flex-col.overflow-hidden,main.overflow-auto{overflow:visible!important;min-width:0}div.w-64{align-self:flex-start;height:100vh;overflow:hidden}.lg\\:hidden.fixed{position:static!important;min-width:0;width:100%}" })
      const sh = await page.evaluate(() => (document.scrollingElement as HTMLElement).scrollHeight)
      const file = `${p.key}-${w}.png`
      await page.screenshot({ path: join(OUT, file), fullPage: sh <= 14000, ...(sh > 14000 ? { clip: { x: 0, y: 0, width: w, height: 14000 } } : {}) })
      if (sw > w || clipped.length) overflow++
      rows.push(`${p.key}\t${w}\t${file}\tscrollWidth=${sw}${sw > w ? " (SIDEWAYS SCROLL)" : ""}${clipped.length ? `\tpast-edge: ${clipped.join(", ")}` : ""}`)
      await ctx.close()
    }
  } finally { await browser.close() }
  writeFileSync(join(OUT, "INDEX.tsv"), rows.join("\n") + "\n")
  console.log(rows.join("\n"))
  console.log(`WAVE159_ZC_SCREENS shots=${rows.length} overflow=${overflow} dir=${OUT}`)
}
main().catch((e) => { console.error(e); process.exit(1) })
