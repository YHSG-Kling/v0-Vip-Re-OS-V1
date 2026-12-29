/**
 * WAVE 159 · ROUND QZ · LANE QP — screenshots of the platform tenant directory and the support view of one customer
 * (the scripts/wave159-zc-screens.ts pattern).
 *
 * WHAT IS RENDERED (said plainly): a COMPONENT RENDER, NOT A LIVE APP. The REAL pages
 * (app/dashboard/superadmin/brokerages/page.tsx and app/dashboard/superadmin/brokerages/[id]/page.tsx) are awaited as the server
 * would await them, and their data comes from the REAL doors (listBrokeragesAction, getBrokerageDetailAction,
 * compareTenantUserViewAction, openTenantSupportGrantFormAction in app/actions/superadmin/brokerage-management.ts) running on the
 * in-memory database seeded with the QP world (scripts/wave159-qp-world.ts) — the same world the guard drives. Only the session
 * seams are stubbed (the signed-in support seat, the capability gate's answer, next/*). The pre-existing management panels
 * below the support view (setup, readiness, entitlements, autonomy, snapshots, import, CRM pull, portal clients, listing sources,
 * the lifecycle buttons) are drawn as labelled placeholders; the people panel and the act-as button are drawn for real. No
 * dashboard shell. Styled by this tree's app/globals.css compiled with the installed Tailwind v4. Every name is fake.
 *
 * Writes ONLY under W159QP_SHOTS (default os.tmpdir()/wave159-qp-ux) — never inside the repository.
 * Run: W159QP_SHOTS=<dir> W159QP_FONTS=<dir> PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers \
 *      NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-qp-screens.ts [pageKey…]
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, dirname } from "node:path"
import { tmpdir } from "node:os"
import { world, BA, U_SUP, U_AG1, T_OPEN } from "./wave159-qp-world"

const ROOT = process.cwd()
const OUT = process.env.W159QP_SHOTS || join(tmpdir(), "wave159-qp-ux")
const FONTS = process.env.W159QP_FONTS || ""
const ONLY = process.argv.slice(2)
mkdirSync(OUT, { recursive: true })
const LABEL = "Component render, not a live app"

const G = globalThis as any
G.__QPS = { React: null as any, mem: null as any, authUser: null as any }
const S = "globalThis.__QPS"
const PANEL = (name: string, title: string) =>
  `export function ${name}() { const R = ${S}.React; return R.createElement('div', { className: 'rounded-lg border border-dashed p-4 text-sm text-muted-foreground' }, ${JSON.stringify(`${title} — existing panel, drawn by its own component (not part of this render)`)}) }`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.mem }`,
  "@/lib/supabase/server": `export async function createClient(){ return { auth: { getUser: async () => ({ data: { user: ${S}.authUser }, error: null }) }, from: (t) => ${S}.mem.from(t) } }; export async function createServerClient(){ return (await createClient()) }`,
  "next/headers": `export async function headers(){ return new Map([["user-agent", "wave159-qp-screens"]]) } export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){} } }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){}",
  "next/navigation": `export function redirect(u){ throw new Error("NEXT_REDIRECT " + u) } export function notFound(){ throw new Error("NEXT_NOT_FOUND") } export function useRouter(){ return { push(){}, replace(){}, refresh(){}, prefetch(){}, back(){} } } export function usePathname(){ return "/dashboard/superadmin/brokerages" } export function useSearchParams(){ return new URLSearchParams() }`,
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "@/lib/ai/models": `const no = async () => { throw new Error("model seam: no model call in this render") }; export const AI_TASK_ROUTING = {}; export function modelIdentityFor(){ return { provider: "fixture", model: "fixture" } } export function selectModelForTask(){ return "fixture" } export class AIFairUseError extends Error {} export const generateAIResponse = no, generateObjectRouted = no, generateTextRouted = no, streamTextRouted = no, generateSimpleText = no, generatePublicContent = no, generateOutboundMessage = no`,
  "@/lib/teams/team-scope": `export async function leadsAgentsTeam(){ return { ok: true, leads: false, ledTeamId: null } }`,
  "@/lib/auth/platform-guard": `export async function requirePlatformCapability(){ return { ok: true, userId: ${S}.authUser?.id ?? null, role: "support", access: "full", error: null } }`,
  "@/app/actions/superadmin/demo-tenant": `export async function getDemoTenantStatusAction(){ return { ok: true, status: null } }`,
  "./demo-showcase-card": `export function DemoShowcaseCard() { const R = ${S}.React; return R.createElement('div', { className: 'rounded-lg border border-dashed p-4 text-sm text-muted-foreground' }, 'Demo showroom card — existing panel, drawn by its own component (not part of this render)') }`,
  "./brokerage-actions": PANEL("BrokerageActions", "Plan and account actions (change plan, pause, suspend, refund)"),
  "./tenant-setup-panel": PANEL("TenantSetupPanel", "Setup steps"),
  "./tenant-readiness-panel": PANEL("TenantReadinessPanel", "Readiness"),
  "./tenant-entitlements-panel": PANEL("TenantEntitlementsPanel", "Features and limits"),
  "./tenant-autonomy-panel": PANEL("TenantAutonomyPanel", "AI autonomy"),
  "./tenant-snapshots-panel": PANEL("TenantSnapshotsPanel", "Configuration snapshots"),
  "./tenant-import-panel": PANEL("TenantImportPanel", "Data import"),
  "./tenant-crm-pull-panel": PANEL("TenantCrmPullPanel", "Pull from another CRM"),
  "./portal-clients-panel": PANEL("PortalClientsPanel", "Portal clients"),
  "./listing-sources-panel": PANEL("ListingSourcesPanel", "Listing sources"),
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    const parent = decodeURIComponent(String(ctx.parentURL ?? ""))
    // Relative panel stubs and the page's own capability gate apply only to the two pages; every other module keeps its real import.
    const pageOnly = spec.startsWith("./") || spec === "@/lib/auth/platform-guard"
    if (STUBS[spec] !== undefined && (!pageOnly || /superadmin\/brokerages\/(\[id\]\/)?page\.tsx$/.test(parent))) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    if (spec.startsWith("@/components/")) { const a = aliasPath(`components/${spec.slice(13)}`) ?? aliasPath(`app/components/${spec.slice(13)}`); if (a) return next(pathToFileURL(a).href, ctx) }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? next(pathToFileURL(a).href, ctx) : next(spec, ctx)
  },
})
globalThis.fetch = (async (u: unknown) => { throw new Error(`network refused in render: ${String(u).slice(0, 80)}`) }) as typeof fetch

type Shot = { key: string; title: string; render: () => Promise<any>; fresh?: boolean }
const WIDTHS = [{ w: 1440, h: 900 }, { w: 1280, h: 800 }, { w: 768, h: 1024 }, { w: 390, h: 844 }, { w: 360, h: 780 }]

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__QPS.React = React
  G.React = React
  const load = (p: string) => import(pathToFileURL(join(ROOT, p)).href)
  const BM = await load("app/actions/superadmin/brokerage-management.ts")
  const Directory = (await load("app/dashboard/superadmin/brokerages/page.tsx")).default
  const Detail = (await load("app/dashboard/superadmin/brokerages/[id]/page.tsx")).default

  // One world, one support seat signed in now. The grant is opened through the REAL door, exactly as the form would.
  G.__QPS.mem = world()
  G.__QPS.authUser = { id: U_SUP, email: "support.seat@example.test", last_sign_in_at: new Date().toISOString() }
  // The page's FORM door is the one public endpoint that opens a grant; it lands on the tenant page with ?grant=<id> (or ?grantError=).
  const form = new FormData()
  for (const [k, v] of Object.entries({ brokerageId: BA, purpose: "troubleshoot", case: `support_ticket:${T_OPEN}`, note: "The agent says a listing vanished from her list after the office move" })) form.set(k, v)
  const landed = await BM.openTenantSupportGrantFormAction(form).then(() => "", (e: Error) => String(e?.message ?? e))
  const landing = new URL(landed.replace(/^NEXT_REDIRECT /, ""), "http://render.invalid")
  const grant = landing.searchParams.get("grant") ?? ""
  if (!grant) throw new Error(`the grant door refused the render's grant: ${landing.searchParams.get("grantError") ?? landed}`)

  const SHOTS: Shot[] = [
    { key: "directory", title: "All brokerages (support seat)", render: () => Directory({ searchParams: Promise.resolve({}) }) },
    { key: "directory-filtered", title: "All brokerages, filtered to Needs attention", render: () => Directory({ searchParams: Promise.resolve({ health: "attention", sort: "name" }) }) },
    // A live grant of yours on this customer applies by itself, so "before a case is opened" is drawn on a world with no grant yet.
    { key: "detail-no-grant", title: "Alpha Realty before a case is opened", fresh: true, render: () => Detail({ params: Promise.resolve({ id: BA }), searchParams: Promise.resolve({}) }) },
    { key: "detail-support-view", title: "Alpha Realty under a recorded case, comparing an agent's view", render: () => Detail({ params: Promise.resolve({ id: BA }), searchParams: Promise.resolve({ grant, compare: U_AG1 }) }) },
  ]
  const shots = SHOTS.filter((s) => !ONLY.length || ONLY.includes(s.key))
  const pages: Record<string, string> = {}
  const classes = new Set<string>()
  const granted = G.__QPS.mem
  for (const s of shots) {
    G.__QPS.mem = s.fresh ? world() : granted
    let markup = ""
    try { markup = renderToStaticMarkup(React.createElement("main", { className: "min-h-screen bg-background" }, await s.render())) }
    catch (e) { markup = `<main><p style="padding:24px;font:16px sans-serif">Could not render ${s.key}: ${String((e as Error).stack).slice(0, 1200)}</p></main>` }
    for (const m of markup.matchAll(/class="([^"]*)"/g)) for (const c of m[1].split(/\s+/)) if (c) classes.add(c)
    pages[s.key] = markup
  }
  G.__QPS.mem = granted
  const views = (G.__QPS.mem.tables.superadmin_audit_log ?? []).filter((r: any) => /^tenant_(access|directory)\./.test(String(r.action))).map((r: any) => r.action)
  console.log(`  · audit rows the render's page loads wrote: ${JSON.stringify(views.reduce((a: Record<string, number>, x: string) => ({ ...a, [x]: (a[x] ?? 0) + 1 }), {}))}`)

  const tw = await import("@tailwindcss/node")
  const cssPath = join(ROOT, "app/globals.css")
  const compiler = await (tw as any).compile(readFileSync(cssPath, "utf8"), { base: dirname(cssPath), onDependency: () => {} })
  writeFileSync(join(OUT, "qp.css"), compiler.build([...classes]))
  const hasFonts = !!FONTS && existsSync(join(FONTS, "geist.woff2"))
  const fontCss = hasFonts ? `<style>@font-face{font-family:"Geist";src:url(/__f/geist.woff2) format("woff2");font-weight:100 900}:root{--font-geist-sans:"Geist"}</style>` : ""
  for (const s of shots) {
    const badge = `<div style="padding:2px 12px;background:#fff;border-bottom:1px dashed #999;font:600 11px/1.6 system-ui,sans-serif;color:#333">${LABEL} · ${s.title}</div>`
    writeFileSync(join(OUT, `${s.key}.html`), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${s.title} — ${LABEL}</title><link rel="stylesheet" href="qp.css">${fontCss}</head><body class="font-sans antialiased bg-background text-foreground">${badge}${pages[s.key]}</body></html>`)
  }
  console.log(`  · rendered ${shots.length} pages, ${classes.size} classes, fonts ${hasFonts ? "loaded" : "fallback"} → ${OUT}`)

  const ORIGIN = "http://ux.wave159qp.test"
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
    for (const s of shots) for (const { w, h } of WIDTHS) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: w < 500, hasTouch: w < 500 })
      const page = await ctx.newPage()
      await page.route("**/*", serve)
      await page.goto(`${ORIGIN}/__z/${s.key}.html`)
      await page.evaluate(() => (document as any).fonts?.ready)
      const sw = await page.evaluate(() => (document.scrollingElement as HTMLElement).scrollWidth)
      // Any visible element whose right edge passes the viewport. The desktop table lives in an overflow-x-auto wrapper on
      // purpose (a wide table scrolls inside its card), so an element inside one is not counted.
      const clipped = await page.evaluate((vw: number) => [...document.querySelectorAll("main *")].filter((el) => {
        if (el.closest('[aria-hidden="true"]') || el.closest(".overflow-x-auto")) return false
        const r = el.getBoundingClientRect(); const st = getComputedStyle(el)
        return r.width > 0 && r.right > vw + 1 && st.visibility !== "hidden" && st.display !== "none"
      }).slice(0, 5).map((el) => `${el.tagName.toLowerCase()}.${String(el.getAttribute("class") ?? "").split(" ").slice(0, 3).join(".")}`), w)
      const sh = await page.evaluate(() => (document.scrollingElement as HTMLElement).scrollHeight)
      const file = `${s.key}-${w}.png`
      await page.screenshot({ path: join(OUT, file), fullPage: sh <= 16000, ...(sh > 16000 ? { clip: { x: 0, y: 0, width: w, height: 16000 } } : {}) })
      if (sw > w || clipped.length) overflow++
      rows.push(`${s.key}\t${w}\t${file}\tscrollWidth=${sw}${sw > w ? " (SIDEWAYS SCROLL)" : ""}${clipped.length ? `\tpast-edge: ${clipped.join(", ")}` : ""}\theight=${sh}`)
      await ctx.close()
    }
  } finally { await browser.close() }
  writeFileSync(join(OUT, "INDEX.tsv"), rows.join("\n") + "\n")
  console.log(rows.join("\n"))
  console.log(`WAVE159_QP_SCREENS shots=${rows.length} overflow=${overflow} dir=${OUT}`)
}
main().catch((e) => { console.error(e); process.exit(1) })
