/**
 * WAVE 159 · ROUND QZ · LANE QE — renders of the coaching-course journey (the scripts/wave159-qu0-screens.ts pattern).
 *
 * WHAT IS RENDERED (said plainly): COMPONENT RENDERS, NOT A LIVE APP. The REAL pages — app/dashboard/coaching/page.tsx (and its
 * client and extras), app/academy/module/[id] (the module reader the course link opens), app/dashboard/admin/learning-modules/
 * approvals/page.tsx (the reviewer's queue) and app/portal/[contactId]/buyer-home.tsx — inside the REAL AppShell where the app
 * frames them, server-rendered with react-dom/server, styled by this tree's app/globals.css compiled with the installed Tailwind v4,
 * photographed by Playwright Chromium. Async server components are awaited in place (the tree is resolved before it is rendered).
 *
 * THE DATA IS NOT HAND-MADE where it matters: the coaching moments, the team lead's rows, the authored course, the learner's view
 * of it, the reviewer's queue and the agent's own article are what the real doors RETURNED in scripts/wave159-qe-guard.ts run with
 * W159QE_DUMP=<dir> (an in-memory database: SIMULATED). Fixed fixtures (named "(fake)") fill only what the guard does not drive:
 * the buyer list's stage cards, the buyer-home contact, the session. Stubbed: the session (useAuth, getAgentContext), the badge
 * fetch, server actions (inert), the command palette, inbox slide-out, banners, voice overlay, and the header's search / user menu
 * / bell (placeholders). React never hydrates, so a details element shows closed and a tab shows its default.
 *
 * MEASURED in the browser (INDEX.tsv): the page's scrollWidth against the viewport (sideways scroll), and, on the coaching page at
 * 390, whether any Stage Playbooks tab is cut (its text wider than its box).
 *
 * Writes ONLY under W159QE_SHOTS (default os.tmpdir()/wave159-qe-ux) — never inside the repository.
 * Run: W159QE_DUMP=<dir> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-qe-guard.ts
 *      W159QE_DUMP=<same dir> W159QE_SHOTS=<dir> W159QE_FONTS=<dir> PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers \
 *      NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-qe-screens.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, dirname, basename, resolve } from "node:path"
import { tmpdir } from "node:os"

const ROOT = process.cwd()
const OUT = process.env.W159QE_SHOTS || join(tmpdir(), "wave159-qe-ux")
const DUMP = process.env.W159QE_DUMP ? resolve(process.env.W159QE_DUMP) : ""
const FONTS = process.env.W159QE_FONTS || ""
if (resolve(OUT).startsWith(`${ROOT}/`)) throw new Error("W159QE_SHOTS must be outside the repository")
if (!DUMP || !existsSync(join(DUMP, "plan-pending.json"))) throw new Error("W159QE_DUMP must hold the guard's dump (run scripts/wave159-qe-guard.ts with W159QE_DUMP first)")
mkdirSync(OUT, { recursive: true })
const LABEL = "Component render, not a live app"
const read = (n: string) => JSON.parse(readFileSync(join(DUMP, `${n}.json`), "utf8"))

const G = globalThis as any
G.__QES = { React: null as any, pathname: "/dashboard/coaching", auth: null as any, badge: undefined as any, seed: {} as Record<string, any[]>, ctx: null as any, coaching: null as any, approvals: null as any }
const S = "globalThis.__QES"
const nothing = (name: string) => `export function ${name}() { return null }`
/** A permissive read-only client: any chain resolves to the scene's seeded rows for that table (never a write, never a network). */
const FAKE_CLIENT = `function fake() { const S = ${S}; const q = (t) => { const rows = S.seed[t] ?? []; const b = new Proxy(function(){}, { get(_, p) {
  if (p === 'then') return (res, rej) => Promise.resolve({ data: rows, error: null, count: rows.length }).then(res, rej)
  if (p === 'maybeSingle' || p === 'single') return () => Promise.resolve({ data: rows[0] ?? null, error: null })
  if (p === 'insert' || p === 'update' || p === 'upsert' || p === 'delete') return () => b
  return () => b } }); return b }
  return { from: q, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: S.auth?.user ?? null }, error: null }), getSession: async () => ({ data: { session: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }, channel: () => ({ on() { return this }, subscribe() { return this } }), removeChannel() {}, storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: '' } }) }) } } }`
const BY_SPEC: Record<string, string> = {
  "server-only": "export{}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/navigation": `export const usePathname = () => ${S}.pathname; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(u){ throw new Error('redirect ' + u) }; export function notFound(){ throw new Error('notFound') }`,
  "swr": `export default function useSWR() { return { data: ${S}.badge, error: undefined, isLoading: false, isValidating: false, mutate() {} } }; export const mutate = () => {}; export function useSWRConfig() { return { mutate() {} } }`,
  "@/lib/auth/useAuth": `export function useAuth() { return ${S}.auth }; export default useAuth`,
  "@/app/components/layout/app-shell": nothing("CommandPalette"),
  "@/app/components/features/agent-assistant/voice-assistant-overlay": nothing("VoiceAssistantOverlay"),
  "@/app/components/notifications/notification-bell": `export function NotificationBell() { const R = ${S}.React; return R.createElement('span', { className: 'inline-flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground', 'aria-label': 'Notifications (placeholder)' }, '•') }`,
  "@/app/components/shared/page-context-assistant": nothing("PageContextAssistant"),
  "@/lib/supabase/server": `${FAKE_CLIENT}; export async function createClient(){ return fake() }; export async function createServerClient(){ return fake() }`,
  "@/lib/supabase/service": `${FAKE_CLIENT}; export function createServiceClient(){ return fake() }; export function createServiceRoleClient(){ return fake() }`,
  "@/lib/supabase/client": `${FAKE_CLIENT}; export function createClient(){ return fake() }; export function createBrowserClient(){ return fake() }; export default createClient`,
  "@/lib/identity/get-agent-context": `export async function getAgentContext(){ return { ...${S}.ctx } }`,
  // The coaching loop's reads return what the real doors returned in the guard (the dump), per scene.
  "@/lib/kernel/agent-coaching": `export async function getAgentWeeklyReport(){ return ${S}.coaching.weekly }; export async function listMyCoachingMoments(){ return ${S}.coaching.moments }; export async function listClientsSharedWithMe(){ return [] }; export async function listTeamCoachingMoments(){ return ${S}.coaching.team }`,
  "@/lib/seller-coaching/coaching-generator": `export async function getSellerCoaching(){ return { coaching_headline: "Keep the seller's price conversation grounded in recent sales (fake)", suggested_talking_points: ["Walk through the three closest recent sales (fake)"], common_objections: [{ objection: "Can we list higher and come down? (fake)", response: "Overpricing loses the first two weeks of attention (fake)." }], next_action_prompt: "Send the updated price review (fake)", success_signals: ["Seller asks about timing (fake)"], risk_signals: ["No showing feedback in a week (fake)"] } }`,
  "@/app/actions/buyer-coaching": `export async function getBuyerCoaching(){ return { success: true, coaching: { coaching_headline: "Narrow the search to what they will actually tour (fake)", suggested_talking_points: ["Confirm the two must-haves (fake)"], common_objections: [{ objection: "We want to wait for rates (fake)", response: "Compare the monthly payment at today's rate with a realistic wait (fake)." }], next_action_prompt: "Book two tours this week (fake)", success_signals: ["Asks for disclosures (fake)"], risk_signals: ["Stopped opening listing alerts (fake)"] } } }`,
  "@/app/actions/assistant": `export async function getCoachingTips(){ return { tips: [] } }; export async function completeSuggestion(){ return { ok: false } }; export async function dismissSuggestion(){ return { ok: false } }`,
  "@/app/actions/learning-modules-approvals": `export async function listPendingApprovalModulesAction(){ return { ok: true, rows: ${S}.approvals.rows } }; export async function listRecentModuleDecisionsAction(){ return { ok: true, rows: ${S}.approvals.recent } }; export async function approveLearningModuleAction(){ return { ok: false, error: "render stub" } }; export async function rejectLearningModuleAction(){ return { ok: false, error: "render stub" } }`,
  "@/lib/kernel/portal": `export async function portalDealClient(c){ return { client: c, brokerageId: "b-fake" } }; export function scopeToDealTenant(q){ return q }; export function selectClientMilestones(r){ return r ?? [] }`,
  "@/lib/identity/resolve-contact-owner": `export async function resolveContactOwnerAgent(){ return { id: "ag-fake", user_id: "u-fake-agent", brokerage_id: "b-fake", full_name: "Morgan Reyes", email: "morgan.fake@example.test", phone_mobile: null, profile_image_url: null } }`,
}
const BY_PARENT: Record<string, Record<string, string>> = {
  "app-shell.tsx": { "./unified-inbox-slideout": nothing("UnifiedInboxSlideOut"), "./impersonation-banner": nothing("ImpersonationBanner"), "./tos-reacceptance-banner": nothing("TosReacceptanceBanner") },
  "header.tsx": {
    "./global-search": `export function GlobalSearch() { const R = ${S}.React; return R.createElement('div', { className: 'flex h-10 w-full items-center rounded-xl border border-border bg-card px-3 text-sm text-muted-foreground' }, 'Search… (placeholder)') }`,
    "./user-menu": `export function UserMenu() { const R = ${S}.React; return R.createElement('span', { className: 'inline-flex h-9 w-9 items-center justify-center rounded-full bg-muted text-xs font-semibold text-foreground', 'aria-label': 'Account menu (placeholder)' }, 'FP') }`,
  },
}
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
    const parent = basename(String(ctx.parentURL ?? "").split("?")[0])
    if (spec.startsWith("./") && BY_PARENT[parent]?.[spec] !== undefined) return { url: dataUrl(BY_PARENT[parent][spec]), shortCircuit: true }
    if (spec.startsWith("@/app/actions/")) { const a = aliasPath(spec.slice(2)); if (a) return { url: dataUrl(actionStub(a)), shortCircuit: true } }
    if (spec.startsWith("@/components/")) { const a = aliasPath(`components/${spec.slice(13)}`) ?? aliasPath(`app/components/${spec.slice(13)}`); if (a) return next(pathToFileURL(a).href, ctx) }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? next(pathToFileURL(a).href, ctx) : next(spec, ctx)
  },
})
for (const k of ["AI_GATEWAY_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY"]) delete process.env[k]
G.fetch = async () => { throw new Error("no network in a render") }

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__QES.React = React
  G.React = React
  const h = React.createElement
  const load = (p: string) => import(pathToFileURL(join(ROOT, p)).href)
  /** Await async server components in place, so the static renderer receives a plain tree. */
  const resolveTree = async (node: any): Promise<any> => {
    if (Array.isArray(node)) return Promise.all(node.map(resolveTree))
    if (!node || typeof node !== "object" || !("type" in node)) return node
    if (typeof node.type === "function" && node.type.constructor?.name === "AsyncFunction") return resolveTree(await node.type(node.props))
    if (node.props && node.props.children !== undefined) return React.cloneElement(node, undefined, ...([] as any[]).concat(await resolveTree(node.props.children)))
    return node
  }

  const { AppShell } = await load("app/components/layout/app-shell.tsx")
  const CoachingPage = (await load("app/dashboard/coaching/page.tsx")).default
  const ApprovalsPage = (await load("app/dashboard/admin/learning-modules/approvals/page.tsx")).default
  const { ModuleReaderClient } = await load("app/academy/module/[id]/module-reader-client.tsx")
  const BuyerHome = (await load("app/portal/[contactId]/buyer-home.tsx")).default

  const pending = read("plan-pending"), weak = read("plan-weak"), withCourse = read("plan-course"), team = read("team")
  const approvals = read("approvals"), learner = read("learner-module"), article = read("ann-article")
  const contacts = [
    { id: "c-fake-1", first_name: "Jordan", last_name: "Lee (fake)", buyer_stage: "BUYER_SEARCHING", contact_persona: "first_time_buyer" },
    { id: "c-fake-2", first_name: "Priya", last_name: "Shah (fake)", buyer_stage: "BUYER_TOURING", contact_persona: "move_up_buyer" },
  ]
  const listings = [{ id: "l-fake-1", property_address: "14 Placeholder Ct (fake)", lifecycle_stage: "active_marketing", seller: { contact_persona: "downsizer" } }]
  const myArticle = { ...article, author_user_id: "u-ann" }

  type Scene = { key: string; title: string; pathname: string; roles: string[]; userType: string; navScope: any; widths: number[]; build: () => Promise<any>; shell: boolean }
  const coachingScene = (key: string, title: string, roles: string[], userType: string, moments: any[], teamRows: any) => ({
    key, title, pathname: "/dashboard/coaching", roles, userType, navScope: { kind: userType === "team_lead" ? "teams" : "own" }, widths: [1440, 390], shell: true,
    build: async () => {
      G.__QES.seed = { contacts, listings, proactive_interventions: [], smart_assistant_suggestions: [], learning_modules: userType === "agent" ? [myArticle] : [] }
      G.__QES.ctx = { isAuthenticated: true, userId: `u-${key}`, agentId: `ag-${key}`, brokerageId: "b-fake", userType, role: userType }
      G.__QES.coaching = { weekly: null, moments, team: teamRows }
      return resolveTree(h(CoachingPage))
    },
  })
  const SCENES: Scene[] = [
    coachingScene("coaching-agent", "Agent, Training & Coaching: a course on the way, and a course that has not helped", ["agent"], "agent", [pending, weak], { ok: true, teams: 0, rows: [] }),
    coachingScene("coaching-teamlead", "Team lead, Training & Coaching: their team's coaching, and their own approved course", ["team_lead"], "team_lead", [withCourse], team),
    { key: "course-reader", title: "Agent, the approved course in the Academy module reader", pathname: "/academy/module/x", roles: ["agent"], userType: "agent", navScope: { kind: "own" }, widths: [1440, 390], shell: true,
      build: async () => h(ModuleReaderClient, { module: learner }) },
    { key: "approvals", title: "Broker owner, Learning Module Approvals: the coaching course waiting for review", pathname: "/dashboard/admin/learning-modules/approvals", roles: ["broker"], userType: "broker_owner", navScope: { kind: "tenant" }, widths: [1440, 390], shell: true,
      build: async () => {
        G.__QES.seed = { users: [{ id: "u-approvals", user_type: "broker_owner" }] }
        G.__QES.approvals = { rows: approvals, recent: [{ id: "d-fake", title: "Writing a clear counteroffer (fake)", status: "published", approved_by: "u-x", approved_at: "2026-11-30T15:00:00.000Z", rejected_by: null, rejected_at: null, rejection_reason: null, decided_by_name: "Bo Owner (fake)" }] }
        return resolveTree(h(ApprovalsPage))
      } },
    { key: "buyer-home", title: "Buyer portal home, search set up (the 'Browse your matches' wording)", pathname: "/portal/c-fake-9", roles: [], userType: "contact", navScope: null, widths: [390, 1440], shell: false,
      build: async () => {
        G.__QES.seed = { contacts: [{ id: "c-fake-9", first_name: "Dana", last_name: "Whitfield (fake)", contact_type: "buyer", buyer_stage: "BUYER_SEARCH_CONFIGURED", agent_id: "ag-fake", contact_persona: "first_time_buyer", brokerage_id: "b-fake" }] }
        return resolveTree(h(BuyerHome, { contactId: "c-fake-9" }))
      } },
  ]

  const classes = new Set<string>()
  const pages: Record<string, string> = {}
  // The markup escapes "&" in attributes; Tailwind reads the class as written in source ("[&_h2]:mt-6"), so unescape first.
  const collect = (markup: string) => { for (const m of markup.matchAll(/class="([^"]*)"/g)) for (const c of m[1].replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").split(/\s+/)) if (c) classes.add(c) }
  for (const s of SCENES) {
    G.__QES.pathname = s.pathname
    G.__QES.badge = { pending_approvals: 1, nav_scope: s.navScope }
    G.__QES.auth = { user: { id: `u-${s.key}`, email: "fake.person@example.test" }, userContext: { id: `u-${s.key}`, userId: `u-${s.key}`, email: "fake.person@example.test", firstName: "Fake", lastName: "Person", roles: s.roles, brokerageId: "b-fake" }, isLoading: false, loading: false, role: s.roles[0], error: null, userPersona: null, async signIn() {}, async signOut() {} }
    let markup = ""
    try {
      const body = await s.build()
      markup = renderToStaticMarkup(s.shell ? h(AppShell, null, body) : h("div", { className: "min-h-screen bg-background" }, body))
    } catch (e) { markup = `<p style="padding:24px;font:16px sans-serif">Could not render ${s.key}: ${String((e as Error).stack).slice(0, 1200).replace(/</g, "&lt;")}</p>` }
    collect(markup)
    pages[s.key] = markup
    console.log(`  · ${s.key}: ${markup.length} bytes${markup.startsWith("<p style") ? " — RENDER FAILED" : ""}`)
  }

  const tw = await import("@tailwindcss/node")
  const cssPath = join(ROOT, "app/globals.css")
  const compiler = await (tw as any).compile(readFileSync(cssPath, "utf8"), { base: dirname(cssPath), onDependency: () => {} })
  writeFileSync(join(OUT, "qe.css"), compiler.build([...classes]))
  const hasFonts = !!FONTS && ["geist.woff2", "newsreader-normal.woff2", "newsreader-italic.woff2"].every((f) => existsSync(join(FONTS, f)))
  const fontCss = hasFonts
    ? `<style>@font-face{font-family:"Geist";src:url(/__f/geist.woff2) format("woff2");font-weight:100 900}@font-face{font-family:"Newsreader";src:url(/__f/newsreader-normal.woff2) format("woff2");font-weight:200 800;font-style:normal}@font-face{font-family:"Newsreader";src:url(/__f/newsreader-italic.woff2) format("woff2");font-weight:200 800;font-style:italic}:root{--font-geist-sans:"Geist";--font-newsreader:"Newsreader"}</style>`
    : ""
  for (const s of SCENES) {
    const badge = `<div style="padding:2px 12px;background:#fff;border-bottom:1px dashed #999;font:600 11px/1.6 system-ui,sans-serif;color:#333">${LABEL} · ${s.title}</div>`
    writeFileSync(join(OUT, `${s.key}.html`), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${s.title} — ${LABEL}</title><link rel="stylesheet" href="qe.css">${fontCss}</head><body class="font-sans antialiased bg-background text-foreground">${badge}${pages[s.key]}</body></html>`)
  }
  console.log(`  · rendered ${SCENES.length} pages, ${classes.size} classes, fonts ${hasFonts ? "loaded" : "fallback"} → ${OUT}`)

  const ORIGIN = "http://ux.wave159qe.test"
  const serve = (r: any) => {
    const u = new URL(r.request().url())
    if (u.pathname.startsWith("/__f/") && hasFonts) { const f = join(FONTS, u.pathname.slice(5)); return existsSync(f) ? r.fulfill({ status: 200, contentType: "font/woff2", body: readFileSync(f) }) : r.fulfill({ status: 404, body: "" }) }
    if (u.pathname.startsWith("/__z/")) { const f = join(OUT, u.pathname.slice(5)); return existsSync(f) ? r.fulfill({ status: 200, contentType: f.endsWith(".css") ? "text/css" : "text/html", body: readFileSync(f) }) : r.fulfill({ status: 404, body: "" }) }
    return r.fulfill({ status: 404, body: "" })
  }
  const { chromium } = await import("playwright")
  const browser = await chromium.launch({ headless: true })
  const rows: string[] = []
  try {
    for (const s of SCENES) for (const w of s.widths) {
      const ctx = await browser.newContext({ viewport: { width: w, height: w < 500 ? 844 : 900 }, deviceScaleFactor: 1, isMobile: w < 500, hasTouch: w < 500 })
      const page = await ctx.newPage()
      await page.route("**/*", serve)
      await page.goto(`${ORIGIN}/__z/${s.key}.html`)
      await page.evaluate(() => (document as any).fonts?.ready)
      // Open the page's <details> so the full draft a reviewer reads is in the picture (React never hydrates here). The header's
      // help menu is a <details> too and stays closed, as a visitor first sees it.
      await page.evaluate(() => document.querySelectorAll("main details").forEach((d) => d.setAttribute("open", "")))
      await page.addStyleTag({ content: ".h-screen{height:auto!important;min-height:100vh}.flex-col.overflow-hidden,main.overflow-auto{overflow:visible!important;min-width:0}div.w-64{align-self:flex-start;height:100vh;overflow:hidden}.lg\\:hidden.fixed{position:static!important;min-width:0;width:100%}.max-h-96{max-height:none!important}" })
      const tabs = await page.evaluate(() => [...document.querySelectorAll('[role="tab"]')].map((t) => { const e = t as HTMLElement; return `${e.textContent?.trim()}${e.scrollWidth > e.clientWidth + 1 ? " (CUT)" : ""}` }).join(" | "))
      const sw = await page.evaluate(() => (document.scrollingElement as HTMLElement).scrollWidth)
      const sh = await page.evaluate(() => (document.scrollingElement as HTMLElement).scrollHeight)
      const file = `${s.key}@${w}.png`
      await page.screenshot({ path: join(OUT, file), fullPage: sh <= 14000, ...(sh > 14000 ? { clip: { x: 0, y: 0, width: w, height: 14000 } } : {}) })
      rows.push(`${s.key}\t${w}\t${file}\tscrollWidth=${sw}${sw > w ? " (SIDEWAYS SCROLL)" : ""}\theight=${sh}${tabs ? `\ttabs: ${tabs}` : ""}`)
      await ctx.close()
    }
  } finally { await browser.close() }
  writeFileSync(join(OUT, "INDEX.tsv"), rows.join("\n") + "\n")
  console.log(rows.join("\n"))
  console.log(`WAVE159_QE_SCREENS shots=${rows.length} dir=${OUT}`)
}
main().catch((e) => { console.error(e); process.exit(1) })
