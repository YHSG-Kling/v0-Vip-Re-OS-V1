/**
 * WAVE 159 · ROUND QZ · LANE QU0 — renders of the shared-shell fixes (the scripts/wave159-zc-screens.ts pattern).
 *
 * WHAT IS RENDERED (said plainly): a COMPONENT RENDER, NOT A LIVE APP. The REAL AppShell (layout/app-shell.tsx: Sidebar,
 * Header, the main column with its footer and launcher clearance, the mobile bottom nav, and the staff assistant's launcher
 * from shared/internal-ai-assistant.tsx) around the REAL Command Center top (exceptions-first-panel.tsx ExceptionsFirstPanel
 * and command-center-client.tsx DecisionRail, fed by lib/kernel/exceptions-first.ts humanInterventionItems and
 * decisionRailFor — the functions page.tsx calls). Server-rendered with react-dom/server, styled by this tree's
 * app/globals.css compiled with the installed Tailwind v4, photographed by Playwright Chromium. Stubbed: the session
 * (useAuth returns a fixed person), the badge fetch (useSWR returns a fixed nav scope), server actions (inert), the command
 * palette, inbox slide-out, banners and voice overlay (render nothing), and the header's search / user menu / bell
 * (placeholders). The "Offices in this view" sentence is page.tsx's server-only markup, rebuilt here around the real
 * plainScopeBasis output. React never hydrates, so a Radix avatar always shows its fallback. Every name is fake.
 *
 * MEASURED in the browser (printed, and written to INDEX.tsv): the header title's rendered width and whether it is cut;
 * the gap between the last card and the assistant launcher with the main column scrolled to the end — with the clearance
 * block, and with it removed (the defect); the launcher's computed `display` with and without an aria-modal dialog open.
 *
 * Writes ONLY under W159QU0_SHOTS (default os.tmpdir()/wave159-qu0-ux) — never inside the repository.
 * Run: W159QU0_SHOTS=<dir> W159QU0_FONTS=<dir> PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers \
 *      NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-qu0-screens.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, dirname, basename } from "node:path"
import { tmpdir } from "node:os"

const ROOT = process.cwd()
const OUT = process.env.W159QU0_SHOTS || join(tmpdir(), "wave159-qu0-ux")
const FONTS = process.env.W159QU0_FONTS || ""
mkdirSync(OUT, { recursive: true })
const LABEL = "Component render, not a live app"

const G = globalThis as any
G.__QUS = { React: null as any, pathname: "/dashboard/admin/command-center", auth: null as any, badge: undefined as any, stubAssistant: false }
const S = "globalThis.__QUS"
const nothing = (name: string) => `export function ${name}() { return null }`
/** Bare specifiers stubbed everywhere. */
const BY_SPEC: Record<string, string> = {
  "server-only": "export{}",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/navigation": `export const usePathname = () => ${S}.pathname; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }`,
  "swr": `export default function useSWR() { return { data: ${S}.badge, error: undefined, isLoading: false, isValidating: false, mutate() {} } }; export const mutate = () => {}; export function useSWRConfig() { return { mutate() {} } }`,
  "@/lib/auth/useAuth": `export function useAuth() { return ${S}.auth }; export default useAuth`,
  "@/app/components/layout/app-shell": nothing("CommandPalette"),
  "@/app/components/features/agent-assistant/voice-assistant-overlay": nothing("VoiceAssistantOverlay"),
  "@/app/components/notifications/notification-bell": `export function NotificationBell() { const R = ${S}.React; return R.createElement('span', { className: 'inline-flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground', 'aria-label': 'Notifications (placeholder)' }, '•') }`,
}
/** Relative specifiers stubbed only from the named parent file. */
const BY_PARENT: Record<string, Record<string, string>> = {
  "app-shell.tsx": { "./unified-inbox-slideout": nothing("UnifiedInboxSlideOut"), "./impersonation-banner": nothing("ImpersonationBanner"), "./tos-reacceptance-banner": nothing("TosReacceptanceBanner") },
  "header.tsx": {
    "./global-search": `export function GlobalSearch() { const R = ${S}.React; return R.createElement('div', { className: 'flex h-10 w-full items-center rounded-xl border border-border bg-card px-3 text-sm text-muted-foreground' }, 'Search… (placeholder)') }`,
    "./user-menu": `export function UserMenu() { const R = ${S}.React; return R.createElement('span', { className: 'inline-flex h-9 w-9 items-center justify-center rounded-full bg-muted text-xs font-semibold text-foreground', 'aria-label': 'Account menu (placeholder)' }, 'FP') }`,
  },
}
/** The fallback when the real assistant cannot server-render: a launcher with the SAME fixed box and marker (disclosed). */
const ASSISTANT_STUB = `export function PageContextAssistant() { const R = ${S}.React; return R.createElement('button', { 'aria-label': 'Open AI Assistant (stand-in: same box and marker as internal-ai-assistant.tsx)', 'data-floating-launcher': '', style: { position: 'fixed', bottom: '24px', right: '24px', zIndex: 9999, width: '52px', height: '52px', borderRadius: '50%', background: '#4f46e5', color: '#fff', border: 0 } }, '✦') }`
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
function actionStub(file: string): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, allowed: false, error: "render stub" })`).join("\n") || "export {}"
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (spec === "@/app/components/shared/page-context-assistant" && G.__QUS.stubAssistant) return { url: dataUrl(ASSISTANT_STUB), shortCircuit: true }
    const parent = basename(String(ctx.parentURL ?? "").split("?")[0])
    if (spec.startsWith("./") && BY_PARENT[parent]?.[spec] !== undefined) return { url: dataUrl(BY_PARENT[parent][spec]), shortCircuit: true }
    if (spec.startsWith("@/app/actions/")) { const a = aliasPath(spec.slice(2)); if (a) return { url: dataUrl(actionStub(a)), shortCircuit: true } }
    if (spec.startsWith("@/components/")) { const a = aliasPath(`components/${spec.slice(13)}`) ?? aliasPath(`app/components/${spec.slice(13)}`); if (a) return next(pathToFileURL(a).href, ctx) }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? next(pathToFileURL(a).href, ctx) : next(spec, ctx)
  },
})
delete process.env.AI_GATEWAY_API_KEY

// ── Fake data (clearly fake; fixed instants, no wall clock) ───────────────────────────────────────────────────────────────
const NOW = new Date("2026-03-04T12:00:00Z")
const OFFICE = "0000c101-0000-4000-8000-000000000001", OFFICE2 = "0000c102-0000-4000-8000-000000000002", TEAM = "0000c201-0000-4000-8000-000000000001"
const NAMES: Record<string, string> = { [OFFICE]: "Harbor Office (fake)", [TEAM]: "Coastline Collective (fake)" }

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__QUS.React = React
  G.React = React
  const h = React.createElement
  const load = (p: string) => import(pathToFileURL(join(ROOT, p)).href)

  // The assistant's real launcher, if it server-renders; else the disclosed stand-in.
  try {
    const IA = await load("app/components/shared/internal-ai-assistant.tsx")
    const probe = renderToStaticMarkup(h(IA.InternalAIAssistant, { role: "broker", userId: "u-fake" }))
    if (!/aria-label="Open AI Assistant"/.test(probe)) throw new Error("no launcher in markup")
  } catch (e) { G.__QUS.stubAssistant = true; console.log(`  · the assistant did not server-render (${String((e as Error).message).slice(0, 120)}) — the stand-in launcher is used`) }

  const { AppShell } = await load("app/components/layout/app-shell.tsx")
  const EF = await load("app/dashboard/admin/command-center/exceptions-first-panel.tsx")
  const CC = await load("app/dashboard/admin/command-center/command-center-client.tsx")
  const EXC = await load("lib/kernel/exceptions-first.ts")
  const MR = await load("lib/kernel/manager-registry.ts")
  const RO = await load("lib/kernel/resolve-user-office.ts")
  const ES = await load("lib/kernel/egress-scope.ts")
  const PL = await load("app/components/layout/plain-label.ts")
  const AV = await load("app/components/ui/avatar.tsx")
  const PUM = await load("app/components/features/portal/base/PortalUserMenu.tsx")

  // ── the decision queue: two drafts by the Campaign Orchestrator, one by the Deal Coordinator ──────────────────────────
  const draft = (id: string, managerKey: string, o: Record<string, unknown> = {}) => ({ id, brokerageId: "b-fake", status: "proposed", queue: "social", actionType: "publish_social_post", managerKey, managerLabel: MR.MANAGERS[managerKey].label, proposedAt: "2026-03-02T12:00:00Z", ageHours: 48, slaLevel: "breached", rationale: "Open house Sunday. Posts two days ahead brought the most visitors last month.", actionInput: { platform: "instagram", caption: "Open house Sunday 1–3 PM at 48 Sample Ave (fake)." }, compliance: { status: "clear", findings: [] }, managedAgentSessionId: null, ...o })
  const ACTIONS = [
    draft("a1", "campaign_orchestrator"),
    draft("a2", "campaign_orchestrator", { id: "a2", actionInput: { platform: "facebook", caption: "Just listed: 9 Placeholder Rd (fake)." } }),
    draft("a3", "deal_coordinator", { queue: "transaction_task", actionType: "transaction_task", slaLevel: "ok", ageHours: 3, proposedAt: "2026-03-04T09:00:00Z", rationale: "The lender has not confirmed the appraisal-gap plan; the financing contingency lapses in five days.", actionInput: { headline: "Financing contingency lapses in 5 days (fake)", detail: "Ask the lender for the plan in writing.", severity: "high" } }),
  ]
  const items = EXC.humanInterventionItems([], ACTIONS, NOW) as any[]
  const exceptions = items.map((x, i) => ({ ...x, rank: i + 1 }))
  const keys = Object.keys(EXC.EXCEPTION_CATEGORIES)
  const cat = (key: string, status: string) => ({ key, label: EXC.EXCEPTION_CATEGORIES[key].label, reader: EXC.EXCEPTION_CATEGORIES[key].reader ?? "", status, count: status === "published" ? exceptions.length : 0, reason: status === "withheld" ? "covers the whole brokerage" : null })
  const activity = { status: "counted", total: 23, windowStart: "2026-03-03T12:00:00Z", windowEnd: "2026-03-04T12:00:00Z", windowSource: "last_visit", denominator: "governed actions", buckets: [], unbucketed: 0, blindSpots: [] }
  const viewOwner = { headline: "", scope: "brokerage", activity, exceptions, categories: keys.map((k) => cat(k, "published")), handledAutomatically: { total: 23, buckets: [{ key: "f", label: "Follow-ups sent", count: 15, byStatus: { executed: 15 } }, { key: "m", label: "Listing media refreshed", count: 8, byStatus: { completed: 8 } }], unbucketed: 0 } }
  const viewLead = { ...viewOwner, scope: "team", categories: [cat("human_intervention", "published"), ...keys.filter((k) => k !== "human_intervention").map((k) => cat(k, "withheld"))] }

  // ── the team lead's scope, through the real hierarchy rule and the real words ────────────────────────────────────────
  const facts = { userId: "u-lead", userType: "team_lead", ownerOfRecordUserId: null, tier: "multi_location", officeIds: [OFFICE, OFFICE2], pinnedLocationId: OFFICE, memberships: [], ledTeamIds: [TEAM], managedOfficeIds: [], teamOffice: { [TEAM]: OFFICE } }
  const leadScope = RO.resolveHierarchyScope(facts)
  const leadLabel = leadScope.kind === "teams" ? ES.describeScope({ kind: "team", teamId: TEAM, teamIds: [TEAM] }) : ES.describeScope({ kind: "location", locationId: OFFICE, locationIds: [OFFICE] })
  // (A tree without plainScopeBasis — the base — prints the raw basis, as its page did.)
  const leadWords = (typeof PL.plainScopeBasis === "function" ? PL.plainScopeBasis(leadScope.basis, NAMES) as string[] : [...leadScope.basis]).slice(0, 2)
  console.log(`  · team lead: hierarchy ${leadScope.kind} · label "${leadLabel}" · basis ${JSON.stringify(leadScope.basis)} → ${JSON.stringify(leadWords)}`)
  const showing = (label: string, words: string[]) => h("section", { "aria-label": "Offices in this view", className: "mx-6 mt-4 rounded-lg border p-3 text-sm" },
    h("div", { className: "flex flex-wrap items-center justify-between gap-2" },
      h("p", null, h("span", { className: "font-medium" }, `Showing: ${label}`), words.length ? h("span", { className: "text-muted-foreground" }, ` — ${words.join("; ")}`) : null),
      h("a", { href: "/dashboard/settings/offices", className: "inline-flex min-h-9 items-center rounded-md border px-3 font-medium" }, "Offices and access")))

  const commandCenter = (userType: string, shape: string, label: string, view: any) => {
    const rail = EF.decisionRailFor({ actions: ACTIONS, userType, isPlatform: false })
    const railNode = h(CC.DecisionRail, { authority: rail.authority, heldSendTotals: null, autoHandled: EF.handledAutomaticallyFor(view) })
    return h(CC.DecisionQueueProvider, { initial: rail.actions, live: rail.authority.mode !== "platform" },
      h("div", { className: "mx-auto w-full max-w-[90rem] px-4 py-5 sm:px-6 lg:px-8 lg:py-8" }, h(EF.ExceptionsFirstPanel, { view, shape, scopeLabel: label, now: NOW, rail: railNode })))
  }
  const gallery = h("div", { className: "mx-auto w-full max-w-[90rem] px-4 py-5 sm:px-6 lg:px-8 lg:py-8" },
    h("h1", { className: "font-display text-2xl" }, "Design Studio — templates (fake)"),
    h("div", { className: "mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" },
      ...["Just listed postcard", "Open house flyer", "Price improvement", "Market snapshot", "Agent intro card", "Neighborhood guide", "Sold announcement", "Coming soon teaser", "Holiday card", "Buyer guide cover", "Seller guide cover", "Testimonial card", "Event invitation", "Rate update", "Team welcome", "Bold video thumbnail"].map((t, i) =>
        h("article", { key: t, "data-card": String(i), className: "rounded-xl border border-border bg-card p-4" },
          h("div", { className: "aspect-[4/3] rounded-lg bg-muted" }),
          h("p", { className: "mt-3 text-sm font-semibold text-foreground" }, t),
          h("p", { className: "text-xs text-muted-foreground" }, "Letter · two sides · brand colors")))))

  type Scene = { key: string; title: string; pathname: string; userType: string; roles: string[]; navScope: any; body: any; widths: number[] }
  const SCENES: Scene[] = [
    { key: "teamlead-cc", title: "Team lead, Command Center (pinned to an office, leads one team)", pathname: "/dashboard/admin/command-center", userType: "team_lead", roles: ["team_lead"], navScope: { kind: "teams" },
      body: h(React.Fragment, null, showing(leadLabel, leadWords), commandCenter("team_lead", "team", leadLabel, viewLead)), widths: [1440, 1280, 390] },
    { key: "owner-cc", title: "Broker owner, Command Center (next best action vs decision card)", pathname: "/dashboard/admin/command-center", userType: "broker_owner", roles: ["broker"], navScope: { kind: "tenant" },
      body: commandCenter("broker_owner", "multi_office_owner", "Brokerage — all locations", viewOwner), widths: [1440] },
    { key: "owner-longtitle", title: "Broker owner on Monthly Intelligence Report (the top-bar title)", pathname: "/dashboard/intelligence-report", userType: "broker_owner", roles: ["broker"], navScope: { kind: "tenant" },
      body: h("div", { className: "p-8 text-sm text-muted-foreground" }, "Page body omitted — this render measures the top bar."), widths: [1536, 1440, 1280, 1024, 768, 390] },
    { key: "owner-gallery", title: "Broker owner, a card grid under the assistant launcher", pathname: "/dashboard/marketing/studio", userType: "broker_owner", roles: ["broker"], navScope: { kind: "tenant" },
      body: gallery, widths: [1440, 390] },
  ]

  const classes = new Set<string>()
  const pages: Record<string, string> = {}
  const collect = (markup: string) => { for (const m of markup.matchAll(/class="([^"]*)"/g)) for (const c of m[1].split(/\s+/)) if (c) classes.add(c) }
  for (const s of SCENES) {
    G.__QUS.pathname = s.pathname
    G.__QUS.badge = { pending_approvals: 3, nav_scope: s.navScope }
    G.__QUS.auth = { user: { id: `u-${s.key}`, email: "fake.person@example.test" }, userContext: { id: `u-${s.key}`, userId: `u-${s.key}`, email: "fake.person@example.test", firstName: "Fake", lastName: "Person", roles: s.roles, brokerageId: "b-fake" }, isLoading: false, loading: false, role: s.roles[0], error: null, userPersona: null, async signIn() {}, async signOut() {} }
    let markup = ""
    try { markup = renderToStaticMarkup(h(AppShell, null, s.body)) } catch (e) { markup = `<p style="padding:24px;font:16px sans-serif">Could not render ${s.key}: ${String((e as Error).stack).slice(0, 900)}</p>` }
    collect(markup)
    pages[s.key] = markup
  }
  // Avatars: the primitive's three cases, and the seller portal's user menu (the round-Z empty circle) with and without a name.
  const avatars = h("div", { className: "flex flex-wrap items-center gap-8 p-8" },
    ...[["photo placeholder + initials", "/placeholder.svg", "DW"], ["photo placeholder, no initials", "/placeholder.svg", ""], ["no src, no initials", undefined, ""]].map(([label, src, ini]) =>
      h("figure", { key: String(label), className: "flex flex-col items-center gap-2" },
        h(AV.Avatar, { className: "h-12 w-12" }, src ? h(AV.AvatarImage, { src, alt: "" }) : null, h(AV.AvatarFallback, { className: ini ? "bg-primary text-primary-foreground" : undefined }, ini)),
        h("figcaption", { className: "text-xs text-muted-foreground" }, String(label)))),
    h("div", { className: "flex items-center gap-4 rounded-xl border border-border bg-card p-3" },
      h(PUM.default, { contact: { id: "c-1", first_name: "Dana", last_name: "Whitfield", email: "dana@example.test", avatar_url: null }, contactId: "c-1" }),
      h(PUM.default, { contact: { id: "c-2", first_name: "", last_name: "", email: "no.name@example.test", avatar_url: "" }, contactId: "c-2" })))
  try { pages.avatars = renderToStaticMarkup(avatars) } catch (e) { pages.avatars = `<p>Could not render avatars: ${String((e as Error).message)}</p>` }
  collect(pages.avatars)

  const tw = await import("@tailwindcss/node")
  const cssPath = join(ROOT, "app/globals.css")
  const compiler = await (tw as any).compile(readFileSync(cssPath, "utf8"), { base: dirname(cssPath), onDependency: () => {} })
  writeFileSync(join(OUT, "qu0.css"), compiler.build([...classes]))
  const hasFonts = !!FONTS && ["geist.woff2", "newsreader-normal.woff2", "newsreader-italic.woff2"].every((f) => existsSync(join(FONTS, f)))
  const fontCss = hasFonts
    ? `<style>@font-face{font-family:"Geist";src:url(/__f/geist.woff2) format("woff2");font-weight:100 900}@font-face{font-family:"Newsreader";src:url(/__f/newsreader-normal.woff2) format("woff2");font-weight:200 800;font-style:normal}@font-face{font-family:"Newsreader";src:url(/__f/newsreader-italic.woff2) format("woff2");font-weight:200 800;font-style:italic}:root{--font-geist-sans:"Geist";--font-newsreader:"Newsreader"}</style>`
    : ""
  const titles: Record<string, string> = Object.fromEntries([...SCENES.map((s) => [s.key, s.title]), ["avatars", "Avatars: the primitive and the seller portal's user menu"]])
  for (const key of Object.keys(pages)) {
    const badge = `<div style="padding:2px 12px;background:#fff;border-bottom:1px dashed #999;font:600 11px/1.6 system-ui,sans-serif;color:#333">${LABEL} · ${titles[key]}</div>`
    writeFileSync(join(OUT, `${key}.html`), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${titles[key]} — ${LABEL}</title><link rel="stylesheet" href="qu0.css">${fontCss}</head><body class="font-sans antialiased bg-background text-foreground">${badge}${pages[key]}</body></html>`)
  }
  console.log(`  · rendered ${Object.keys(pages).length} pages, ${classes.size} classes, fonts ${hasFonts ? "loaded" : "fallback"}, assistant ${G.__QUS.stubAssistant ? "stand-in" : "real"} → ${OUT}`)

  const ORIGIN = "http://ux.wave159qu0.test"
  const serve = (r: any) => {
    const u = new URL(r.request().url())
    if (u.pathname.startsWith("/__f/") && hasFonts) { const f = join(FONTS, u.pathname.slice(5)); return existsSync(f) ? r.fulfill({ status: 200, contentType: "font/woff2", body: readFileSync(f) }) : r.fulfill({ status: 404, body: "" }) }
    if (u.pathname.startsWith("/__z/")) { const f = join(OUT, u.pathname.slice(5)); return existsSync(f) ? r.fulfill({ status: 200, contentType: f.endsWith(".css") ? "text/css" : "text/html", body: readFileSync(f) }) : r.fulfill({ status: 404, body: "" }) }
    return r.fulfill({ status: 404, body: "" })
  }
  const { chromium } = await import("playwright")
  const browser = await chromium.launch({ headless: true })
  const rows: string[] = []
  const shoot = async (key: string, w: number, file: string, prep?: (page: any) => Promise<string>, full = false) => {
    const vh = w < 500 ? 844 : 900
    const ctx = await browser.newContext({ viewport: { width: w, height: vh }, deviceScaleFactor: 1, isMobile: w < 500, hasTouch: w < 500 })
    const page = await ctx.newPage()
    await page.route("**/*", serve)
    await page.goto(`${ORIGIN}/__z/${key}.html`)
    await page.evaluate(() => (document as any).fonts?.ready)
    const title = await page.evaluate((vw: number) => {
      const el = document.querySelector("header p.truncate.font-semibold") as HTMLElement | null
      // Anything in the top bar whose right edge passes the viewport (a header that pushes the page sideways).
      const past = [...document.querySelectorAll("header *")].filter((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && r.right > vw + 1 && getComputedStyle(x).visibility !== "hidden" }).slice(0, 3).map((x) => `${x.tagName.toLowerCase()}[${x.getAttribute("aria-label") ?? String(x.getAttribute("class") ?? "").split(" ").slice(0, 2).join(".")}]`)
      return el ? `${JSON.stringify(el.textContent?.trim())} width=${Math.round(el.getBoundingClientRect().width)} cut=${el.scrollWidth > el.clientWidth + 1}${past.length ? ` HEADER PAST EDGE: ${past.join(", ")}` : ""}` : "no title element"
    }, w)
    const note = prep ? await prep(page) : ""
    if (full) {
      await page.addStyleTag({ content: ".h-screen{height:auto!important;min-height:100vh}.flex-col.overflow-hidden,main.overflow-auto{overflow:visible!important;min-width:0}div.w-64{align-self:flex-start;height:100vh;overflow:hidden}.lg\\:hidden.fixed{position:static!important;min-width:0;width:100%}" })
    }
    const sh = await page.evaluate(() => (document.scrollingElement as HTMLElement).scrollHeight)
    await page.screenshot({ path: join(OUT, file), fullPage: full && sh <= 12000, ...(full && sh > 12000 ? { clip: { x: 0, y: 0, width: w, height: 12000 } } : {}) })
    const sw = await page.evaluate(() => (document.scrollingElement as HTMLElement).scrollWidth)
    rows.push(`${key}\t${w}\t${file}\ttitle ${title}\tscrollWidth=${sw}${sw > w ? " (SIDEWAYS SCROLL)" : ""}${note ? `\t${note}` : ""}`)
    await ctx.close()
  }
  // The gap between the last card and the launcher, main scrolled to its end. Positive = clear; negative = covered.
  const gap = async (page: any) => page.evaluate(() => {
    const main = document.querySelector("main") as HTMLElement
    main.scrollTop = main.scrollHeight - main.clientHeight
    const se = document.scrollingElement as HTMLElement
    se.scrollTop = se.scrollHeight
    const scrolled = `main ${main.scrollTop}/${main.scrollHeight - main.clientHeight}`
    const cards = [...document.querySelectorAll("[data-card]")] as HTMLElement[]
    const last = cards[cards.length - 1]
    const launchers = [...document.querySelectorAll('[data-floating-launcher], button[aria-label="Open AI Assistant"]')] as HTMLElement[]
    const l = launchers.find((x) => getComputedStyle(x).display !== "none")
    if (!last || !l) return `card ${!!last} launcher ${!!l}`
    const a = last.getBoundingClientRect(), b = l.getBoundingClientRect()
    const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left)
    const foot = document.querySelector('main footer') as HTMLElement | null
    const footer = foot ? ` · footer top ${Math.round(foot.getBoundingClientRect().top)}${foot.getBoundingClientRect().top < a.bottom ? " (ACROSS THE CARDS)" : " (after the cards)"}` : ""
    return (overlapX <= 0 ? `no horizontal overlap` : `last card bottom ${Math.round(a.bottom)} · launcher top ${Math.round(b.top)} · gap ${Math.round(b.top - a.bottom)}px`) + `${footer} (${scrolled})`
  })
  try {
    for (const s of SCENES) for (const w of s.widths) {
      if (s.key === "owner-gallery") {
        await shoot(s.key, w, `${s.key}-${w}-end.png`, async (p) => `WITH clearance: ${await gap(p)}`)
        await shoot(s.key, w, `${s.key}-${w}-end-noclearance.png`, async (p) => { await p.evaluate(() => document.querySelector("[data-launcher-clearance]")?.remove()); return `clearance REMOVED (the defect): ${await gap(p)}` })
        await shoot(s.key, w, `${s.key}-${w}-modal.png`, async (p) => p.evaluate(() => {
          const l = document.querySelector('[data-floating-launcher], button[aria-label="Open AI Assistant"]') as HTMLElement | null
          const before = l ? getComputedStyle(l).display : "absent"
          const d = document.createElement("div")
          d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-label", "Template gallery (fake)")
          d.style.cssText = "position:fixed;inset:0;z-index:50;background:#0b1220;color:#f5f1ea;padding:32px;font:600 18px system-ui"
          d.textContent = "Full-screen gallery dialog (aria-modal) — the launcher must not paint over this corner."
          document.body.appendChild(d)
          const after = l ? getComputedStyle(l).display : "absent"
          return `launcher display before dialog: ${before} · with aria-modal dialog open: ${after}`
        }))
      } else await shoot(s.key, w, `${s.key}-${w}.png`, undefined, s.key !== "owner-longtitle")
    }
    await shoot("avatars", 1024, "avatars-1024.png")
  } finally { await browser.close() }
  writeFileSync(join(OUT, "INDEX.tsv"), rows.join("\n") + "\n")
  console.log(rows.join("\n"))
  console.log(`WAVE159_QU0_SCREENS shots=${rows.length} dir=${OUT}`)
}
main().catch((e) => { console.error(e); process.exit(1) })
