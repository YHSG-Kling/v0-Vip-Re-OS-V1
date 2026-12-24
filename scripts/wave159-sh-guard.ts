#!/usr/bin/env tsx
/**
 * WAVE 159 ROUND QZ — LANE SH: the shell, as a stranger meets it (SH1–SH13).
 *
 *   SH1  the top bar names the page (from the menus in app/config/navigation-config.ts), never "Workspace" on a named page
 *   SH2  the rail never breaks the product's name; the settings chrome names the session's tenant
 *   SH3  the header's scope chip wraps instead of ending in "…" (layout: source rule — still needs a capture at 768)
 *   SH4  the end of a page clears the docked launcher below lg, once, at the shell (computed from the dock's own CSS)
 *   SH5  /mobile shows ONE bottom bar, hidden from lg, and a skip link past a long list
 *   SH6  the settings strip scrolls its OWN lit tab into view, re-run when the list arrives (source rule — needs a capture at 390)
 *   SH7  a listing presentation's crumb reads "Listing presentations", under a "My Listings" link
 *   SH8  the error page's second door is the failing portal's own home, read from the PATH
 *   SH9  a sub-menu destination the page already links to is listed once on the screen
 *   SH10 a brief with nothing under any question says so once, not five times
 *   SH11 a disabled Button: text and edge at least 3:1, and not the enabled look (computed from the tokens, both themes)
 *   SH12 a team lead's hub: their team's people, the brokerage's plan labelled as the brokerage's, and NO brokerage invoices
 *   SH13 the brand's phone is the agent's own before the brokerage's
 *
 * Run:  npx tsx scripts/wave159-sh-guard.ts            (W159SH_ROOT=<tree> to judge another tree — red-at-base runs)
 * Every NEGATIVE is red at base-qz4 and green on the branch; every POSITIVE CONTROL holds on both.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { parseColor, contrast, blend, type RGB } from "./ui-contrast-math"
import { SCHEMA_SNAPSHOT } from "./schema-snapshot"

const ROOT = process.env.W159SH_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))
const tokens = (f: string) => blankStrings(stripComments(raw(f)))

// ── seams: modules load from ROOT; Next-only specifiers, the Supabase clients and the paid SDKs are stubbed ─────────────────
const G = globalThis as any
G.__SH = { React: null as any, pathname: "/", db: null as any, service: null as any, user: null as any }
const S = "globalThis.__SH"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": `export const usePathname = () => ${S}.pathname; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(u){ throw new Error('NEXT_REDIRECT ' + u) }; export function notFound(){ throw new Error('NEXT_NOT_FOUND') }`,
  "@/lib/supabase/server": `export async function createClient() { return ${S}.db }; export { createClient as createServerClient }`,
  "@/lib/supabase/service": `export function createServiceClient() { return ${S}.service ?? ${S}.db }`,
  "@/lib/supabase/client": `export function createClient() { return { auth: { async getSession() { return { data: { session: null } } }, async getUser() { return { data: { user: null } } }, onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } } } } } }`,
  "@/lib/stripe": "export const STRIPE_API_VERSION = 'fixture'; export const stripe = { subscriptions: { retrieve: async () => { throw new Error('no Stripe in the SH guard') }, update: async () => { throw new Error('no Stripe in the SH guard') } } }",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){}",
  "@/lib/providers/dispatch": "export const dispatchEmail = async () => ({ success: false, error: 'mail seam' })",
  "@/lib/ai/models": "const no = async () => { throw new Error('model seam') }; export const generateTextRouted = no; export const generateObjectRouted = no; export function selectModelForTask(){ return { model: 'fixture' } }",
}
for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "RESEND_API_KEY", "STRIPE_SECRET_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "AI_GATEWAY_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[k]
G.fetch = async () => { throw new Error("no network in the SH guard") }
process.on("unhandledRejection", () => { /* fire-and-forget echoes; fatal to nothing */ })
function actionStub(file: string | URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "guard stub" })`).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const alias = (spec: string): string => {
  const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
  return a ? pathToFileURL(a).href : realUrl(spec.slice(2))
}
const SELF = import.meta.url
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if ((ctx?.parentURL ?? "").startsWith("data:") || ctx?.parentURL === SELF) return r // the guard's own imports load for real
    const path = String(r.url ?? "").split("?")[0]
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path) && !path.endsWith("/billing.ts")) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim()
const quiet = async (f: () => Promise<any>): Promise<any> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}

// ── CSS: the design tokens and the launcher dock, read from app/globals.css (never restated here) ────────────────────────────
const css = raw("app/globals.css")
function tokenBlock(selector: RegExp): Record<string, string> {
  const m = selector.exec(css)
  if (!m) return {}
  const body = css.slice(m.index + m[0].length, css.indexOf("}", m.index))
  return Object.fromEntries([...body.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)].map((x) => [x[1], x[2].trim()]))
}
/** A length in rem: rem terms + px/16; env(...) reads as 0 (no notch) — the conservative, smallest dock. */
function remOf(expr: string): number {
  const e = expr.replace(/env\([^()]*(\([^()]*\))?[^()]*\)/g, "0")
  let n = 0
  for (const m of e.matchAll(/([\d.]+)(rem|px)/g)) n += m[2] === "rem" ? Number(m[1]) : Number(m[1]) / 16
  return n
}

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__SH.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  console.log(`root: ${ROOT}${AT_BASE ? "  (judging ANOTHER tree)" : ""}`)

  // ═══ SH1 / SH7 ════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SH1 / SH7 · the top bar and the trail name the page, from the menus")
  const NAV = await load("app/config/navigation-config.ts")
  const agentItems = fn(NAV, "getNavigationForRole") ? NAV.getNavigationForRole("agent").sidebarItems : []
  const ctx = (path: string, items = agentItems, roles = ["agent"]) => (fn(NAV, "shellPageContext") ? NAV.shellPageContext(path, items, roles) : null)
  const titleOf = (path: string) => (ctx(path) as any)?.title ?? null
  const anyLabel = (href: string): string | null => {
    const walk = (l: any[] | undefined): string | null => { for (const i of l ?? []) { if (i.href === href) return i.label; const c = walk(i.children); if (c) return c } return null }
    for (const nav of Object.values(NAV?.NAVIGATION_BY_ROLE ?? {}) as any[]) { const x = walk(nav?.sidebarItems); if (x) return x }
    return null
  }
  const named: Array<[string, string | null]> = [
    ["/dashboard/campaigns/ads", anyLabel("/dashboard/campaigns/ads")],
    ["/dashboard/admin/phone-settings", anyLabel("/dashboard/admin/phone-settings")],
    ["/dashboard/admin/command-center", anyLabel("/dashboard/admin/command-center")],
    ["/dashboard/intelligence", "Intelligence"],
    ["/dashboard/onboarding/admin", "Agent onboarding progress"],
    ["/mobile/contacts", "Contacts"],
  ]
  check("SH1 POSITIVE CONTROL: the menus name the ads, phone and Command Center pages (so the expectations below are derived, not typed)",
    named.slice(0, 3).every(([, l]) => !!l), named.slice(0, 3))
  const titles = named.map(([p, want]) => ({ p, want, got: titleOf(p) }))
  check("SH1 NEGATIVE (red at base: \"Workspace\") — an agent's top bar names the ads, admin phone, Command Center (refused), intelligence, onboarding-admin and mobile contacts pages",
    titles.every((t) => !!t.want && t.got === t.want), titles)
  const ownHref = (agentItems.flatMap((i: any) => [i, ...(i.children ?? [])]).find((i: any) => i.href && i.href.split("/").filter(Boolean).length >= 2) as any)?.href ?? null
  const own = ownHref ? (ctx(ownHref) as any) : null
  check("SH1 POSITIVE CONTROL: a page in the person's own menu is titled by the last crumb of their own trail",
    !!own && own.crumbs.length > 0 && (own.title ?? own.crumbs[own.crumbs.length - 1].label) === own.crumbs[own.crumbs.length - 1].label, { ownHref, own })
  const refused = ctx("/dashboard/admin/phone-settings") as any
  check("SH1 POSITIVE CONTROL (k1 §B holds): the agent's TRAIL for an admin page is still empty — only the title names the page they are on",
    !!refused && refused.crumbs.length === 0, refused?.crumbs)
  check("SH1 POSITIVE CONTROL: a path no menu and no page-within entry names has no title (the header keeps its neutral word); a portal root never names every page under it",
    titleOf("/dashboard/zz-no-such-page") == null && titleOf("/vendor/zz-no-such-page") == null, { dash: titleOf("/dashboard/zz-no-such-page"), vendor: titleOf("/vendor/zz-no-such-page") })
  const hdr = code("app/components/layout/header.tsx")
  check("SH1 NEGATIVE (red at base) — the header's title reads the page model's title before the last crumb",
    /const current = page\.title \?\? page\.crumbs\[page\.crumbs\.length - 1\]\?\.label/.test(hdr))
  const pres = fn(NAV, "breadcrumbsFor") ? NAV.breadcrumbsFor("/dashboard/listings/presentations/p-42", agentItems, ["agent"]) : []
  const listingsLabel = (() => { const t = fn(NAV, "breadcrumbsFor") ? NAV.breadcrumbsFor("/dashboard/listings", agentItems, ["agent"]) : []; return t[t.length - 1]?.label ?? null })()
  check("SH7 NEGATIVE (red at base: \"My Listings\") — a listing presentation's last crumb is \"Listing presentations\", under the listings item as a LINK",
    pres[pres.length - 1]?.label === "Listing presentations" && pres.some((c: any) => c.label === listingsLabel && c.href === "/dashboard/listings"), pres)
  const listing = fn(NAV, "breadcrumbsFor") ? NAV.breadcrumbsFor("/dashboard/listings/l-7", agentItems, ["agent"]) : []
  check("SH7 POSITIVE CONTROL: a listing's own page still ends on the listings item (only the presentations branch moved)",
    !!listingsLabel && listing[listing.length - 1]?.label === listingsLabel, { listing, listingsLabel })

  // ═══ SH2 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SH2 · the rail never breaks the product's name; the settings chrome names the tenant")
  const SB = await load("app/components/layout/sidebar.tsx")
  const PB = await load("lib/platform/product-brand.ts")
  const product = PB?.DEFAULT_PRODUCT_BRAND?.name ?? "Real Estate OS"
  if (fn(SB, "Sidebar")) {
    G.__SH.pathname = "/dashboard/contacts"
    const navigation = { sidebarItems: agentItems, topNavItems: [], mobileBottomNav: [], commandPaletteItems: [] }
    const ctxUser = { roles: ["agent"], firstName: "Dana", lastName: "Whitfield" }
    const html = render(h(SB.Sidebar, { navigation, userContext: ctxUser, badgeCounts: {}, tenantName: "Larkhaven Realty Group" }))
    const productLine = new RegExp(`<p\\b[^>]*class="[^"]*\\bwhitespace-nowrap\\b[^"]*"[^>]*>${product}</p>`)
    check("SH2 NEGATIVE (red at base: \"Dana Whitfield · Real Estate OS\" in one line-clamp-2 break-words line) — the product's name is a line of its own that never wraps",
      productLine.test(html) && !/Whitfield · /.test(visible(html)), visible(html).slice(0, 200))
    const tile = fn(PB, "brandTileInitials") ? PB.brandTileInitials("Larkhaven Realty Group", product) : null
    check("SH2 POSITIVE CONTROL: the rail still leads with the session tenant's name and its initials tile (brandTileInitials), and names the person",
      /data-tenant-name=""[^>]*>Larkhaven Realty Group</.test(html) && !!tile && tile !== "R" && html.includes(`>${tile}<`) && /Dana Whitfield/.test(visible(html)), { tile, html: html.slice(0, 900) })
  } else check("SH2 Sidebar", false, SB?.__err ?? absent("Sidebar"))
  const settingsLayout = code("app/settings/layout.tsx")
  check("SH2 NEGATIVE (red at base: an empty <div></div> where the tenant goes) — the settings chrome names the tenant from the session feed the shell reads (layout rule; still needs a capture)",
    /useSWR[^(]*\(\s*user \? '\/api\/dashboard\/badge-counts'/.test(settingsLayout) && /data-tenant-name=""[^>]*>\s*\{tenantName\}/.test(settingsLayout) && !/<div><\/div>/.test(settingsLayout))
  check("SH2 POSITIVE CONTROL: the feed names the tenant from the SESSION (the route never reads a tenant from the request)",
    /tenant_name/.test(code("app/api/dashboard/badge-counts/route.ts")) && !/searchParams\.get\(["']brokerage/.test(code("app/api/dashboard/badge-counts/route.ts")))

  // ═══ SH3 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SH3 · the scope chip wraps under the title instead of ending in \"…\" (layout rule — still needs a capture at 768)")
  const titleRow = /<div className="(flex min-w-0[^"]*overflow-hidden)">/.exec(hdr)?.[1] ?? ""
  const chipLabel = /<span className="([^"]*)">\{chip\.label\}<\/span>/.exec(hdr)?.[1] ?? null
  check("SH3 NEGATIVE (red at base: the chip's label truncates and is held to 55% of a row that cannot wrap) — the title row wraps and the chip's label is never truncated",
    /\bflex-wrap\b/.test(titleRow) && chipLabel !== null && !/\btruncate\b/.test(chipLabel) && /\bbreak-words\b/.test(chipLabel) && !/max-w-\[55%\]/.test(hdr), { titleRow, chipLabel })
  check("SH3 POSITIVE CONTROL: the title row still clips (overflow-hidden) so the chip never paints over the search", /overflow-hidden/.test(titleRow))

  // ═══ SH4 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SH4 · the end of every page clears the docked launcher below lg — once, at the shell (computed from the dock's own CSS)")
  const rootTokens = tokenBlock(/:root\s*\{/g)
  const bases = [...css.matchAll(/--launcher-base:\s*([^;]+);/g)].map((m) => m[1].trim())
  // The tallest launcher that DOCKS, read from each launcher's own source. The mic (slot 1, h-14 = 3.5rem) left the dock for
  // the header at every width (wave 159 round QZ, lane SE), and the onboarding "Setup help" left it for the page's own flow
  // (lane TE: in slot 3 it sat on the rows at 390); what still floats is the assistant's bubble (where it floats — the portals;
  // 52px). A launcher that no longer docks is measured only if it docks again. The clearance must clear the TALLEST of them.
  const assistant = code("app/components/shared/internal-ai-assistant.tsx")
  const setupPill = code("app/components/features/onboarding/AISetupAssistant.tsx")
  const fab = code("app/components/layout/floating-voice-fab.tsx")
  const dockedRem: Record<string, number> = {
    assistant: (() => { const m = /bottom:\s*"var\(--launcher-base, 24px\)"[\s\S]{0,200}?height:\s*"(\d+)px"/.exec(assistant); return m ? Number(m[1]) / 16 : NaN })(),
    ...(/launcher-slot-[23]\b/.test(setupPill) ? { setupPill: (() => { const m = /launcher-slot-[23][^"]*\bpy-(\d+)\b[\s\S]{0,200}?\bh-(\d+)\b/.exec(setupPill); return m ? (2 * Number(m[1]) + Number(m[2])) / 4 : NaN })() } : {}),
    ...(/launcher-slot-1[\s\S]{0,200}?\bh-(\d+)\b/.test(fab) ? { mic: Number(/launcher-slot-1[\s\S]{0,200}?\bh-(\d+)\b/.exec(fab)![1]) / 4 } : {}),
  }
  const micRem = Math.max(...Object.values(dockedRem))
  const shell = code("app/components/layout/app-shell.tsx")
  const clearanceClass = /data-launcher-clearance="" className="([^"]+)"/.exec(shell)?.[1] ?? ""
  const clearanceRem = (base: string): number => {
    const first = clearanceClass.split(/\s+/).find((c) => /^h-/.test(c)) ?? ""
    const fixed = /^h-(\d+)$/.exec(first)
    if (fixed) return Number(fixed[1]) / 4
    const calc = /^h-\[calc\(var\(--launcher-base\)_\+_([\d.]+rem)\)\]$/.exec(first)
    return calc ? remOf(base) + remOf(calc[1]) : NaN
  }
  const dock = bases.map((b) => ({ base: b, dockTop: remOf(b) + micRem, clearance: clearanceRem(b) }))
  check("SH4 POSITIVE CONTROL: the dock's geometry is read — two launcher bases (desktop 1.5rem; below lg above the bottom nav) and the tallest docked launcher, 3.5rem (the assistant's bubble where it floats)",
    bases.length >= 2 && remOf(bases[0]) === 1.5 && remOf(bases[1]) > 6 && Object.values(dockedRem).every(Number.isFinite) && micRem >= 2.75, { bases, dockedRem })
  check("SH4 NEGATIVE (red at base: a fixed h-24 = 6rem ended the page 3.5rem UNDER the docked mic) — the clearance after the page is at least the dock's top, with and without the bottom nav",
    dock.length >= 2 && dock.every((d) => d.clearance >= d.dockTop), dock)
  const pages = [["app/dashboard/intelligence/intelligence-os-client.tsx", "intelligence"], ["app/dashboard/admin/users/page.tsx", "admin users"]] as const
  check("SH4 NEGATIVE (red at base: pb-24 on two pages, doubling the shell's room) — no page adds its own launcher padding; each leaves a tombstone naming the shell",
    pages.every(([f]) => !!code(f) && !/className="[^"]*\bpb-24\b/.test(code(f)) && /TOMBSTONE[^\n]*SH4[\s\S]{0,300}app-shell\.tsx/.test(raw(f))),
    pages.map(([f]) => ({ f, pb24: /className="[^"]*\bpb-24\b/.test(code(f)) })))
  check("SH4 POSITIVE CONTROL: from lg the clearance keeps its 5rem (lg:h-20) and main keeps the bottom nav's pb-20 below lg",
    /\blg:h-20\b/.test(clearanceClass) && /<main id="main-content"[^>]*pb-20 lg:pb-0/.test(shell), clearanceClass)

  // ═══ SH5 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SH5 · /mobile shows ONE bottom bar, gone from lg, with a skip link past a long list")
  const MBN = await load("app/mobile/mobile-bottom-nav.tsx")
  const ML = await load("app/mobile/layout.tsx")
  G.__SH.pathname = "/mobile/contacts"
  const mnav = fn(MBN, "MobileBottomNav") ? render(h(MBN.MobileBottomNav)) : `NOT LOADED ${MBN?.__err ?? ""}`
  const navTag = /<nav\b[^>]*>/.exec(mnav)?.[0] ?? ""
  check("SH5 NEGATIVE (red at base: the /mobile bar drew at 1440 over the page) — the /mobile bar is lg:hidden and is the dock's bottom nav (data-mobile-bottom-nav)",
    /\blg:hidden\b/.test(navTag) && /data-mobile-bottom-nav=""/.test(navTag), navTag)
  check("SH5 NEGATIVE (red at base: the shell's bar stacked on the /mobile bar) — the shell's bottom nav steps aside under /mobile",
    /const hideBottomNav = [^\n]*pathname\.startsWith\('\/mobile\/'\)/.test(shell))
  const layoutHtml = fn(ML, "default") ? render(h(ML.default, null, h("ul", null, ...Array.from({ length: 3 }, (_, i) => h("li", { key: i }, h("a", { href: `/mobile/contacts/c${i}` }, `Contact ${i}`)))))) : `NOT LOADED ${ML?.__err ?? ""}`
  const navId = /<nav\b[^>]*\bid="([^"]+)"/.exec(layoutHtml)?.[1]
  check("SH5 NEGATIVE (red at base: no way past 60 contacts but tabbing) — the /mobile layout's first stop is a skip link to the section's menu, and the target exists",
    !!navId && new RegExp(`^<div[^>]*><a href="#${navId}"[^>]*>Skip to the mobile menu</a>`).test(layoutHtml), layoutHtml.slice(0, 400))
  check("SH5 POSITIVE CONTROL: the /mobile bar still offers its five tabs", ["/mobile/assistant", "/mobile/approvals", "/mobile/voice", "/mobile/contacts", "/support"].every((href) => mnav.includes(`href="${href}"`)), mnav.slice(0, 300))

  // ═══ SH6 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SH6 · the settings strip scrolls its OWN lit tab into view (R2's pattern) — re-run when the list arrives (needs a capture at 390)")
  /** The finder: an effect that sets the strip's own scrollLeft from the lit item's box (R2's studio pattern) and never calls
   *  scrollIntoView (which may scroll the page). Returns the effect's dependency list, or null. */
  const ownStripScroll = (src: string): string | null => {
    if (/scrollIntoView/.test(src)) return null
    const m = /useEffect\(\(\) => \{[\s\S]*?(?:\.scrollLeft = |\.scrollTo\(\{ left: )Math\.max\(0, [\s\S]*?getBoundingClientRect\(\)\.left[\s\S]*?\}, \[([^\]]*)\]\)/.exec(src)
    return m ? m[1] : null
  }
  // Round QZ pass 6 (lane TB): the shared hook no longer scrolls (useTabStripFit folds what does not fit into "More"), so the
  // positive control is R2's pattern itself, as a specimen — the finder must still recognise it.
  const studioDeps = ownStripScroll("useEffect(() => { const on = el.querySelector(sel); const box = el.getBoundingClientRect(); el.scrollTo({ left: Math.max(0, el.scrollLeft + on.getBoundingClientRect().left - box.left) }) }, [pathname, items])")
  check("SH6 POSITIVE CONTROL: the finder recognises R2's pattern (a specimen of the strip scrolling its own lit item into view)", studioDeps !== null, studioDeps)
  const ssDeps = ownStripScroll(code("app/components/settings/SettingsSidebar.tsx"))
  check("SH6 NEGATIVE (red at base: scrollIntoView on [pathname] only — the admin tabs arrive after it ran) — the strip scrolls itself, re-run when the path OR the list changes",
    ssDeps !== null && /pathname/.test(ssDeps) && ssDeps.split(",").length >= 2, ssDeps)

  // ═══ SH8 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SH8 · the error page's second door is the failing portal's own home, read from the path")
  const ER = await load("app/error.tsx")
  const door = (path: string) => {
    G.__SH.pathname = path
    const html = fn(ER, "default") ? render(h(ER.default, { error: Object.assign(new Error("x"), { digest: "d" }), reset() {} } as any)) : `NOT LOADED ${ER?.__err ?? ""}`
    const links = [...html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/g)].map((m) => ({ href: m[1], label: m[2] }))
    return { html, link: links[links.length - 1] ?? null }
  }
  const portalCases: Array<[string, string]> = [
    ["/vendor/jobs/j-9", "/vendor/jobs"], ["/vendor/jobs", "/vendor/dashboard"],
    ["/lender/pipeline", "/lender/dashboard"], ["/lender/dashboard", "/lender/pipeline"], ["/portal/lender/loans/7", "/lender/dashboard"],
    ["/title/orders/3", "/title/dashboard"], ["/title/dashboard", "/title/orders"],
    ["/portal/c-1234/documents", "/portal/c-1234"], ["/portal/c-1234", "/support"],
  ]
  const got = portalCases.map(([p, want]) => ({ p, want, got: door(p).link?.href }))
  check("SH8 NEGATIVE (red at base: every portal got \"/dashboard\") — vendor → their jobs, lender / title / client → their own home; on a failing home, that portal's working list",
    got.every((g) => g.got === g.want), got)
  const staff = door("/dashboard/contacts/c-1")
  check("SH8 POSITIVE CONTROL: a staff page still offers \"Try Again\" and the dashboard", /Try Again/.test(staff.html) && staff.link?.href === "/dashboard" && /Back to Dashboard/.test(staff.link?.label ?? ""), staff.link)
  const erCode = tokens("app/error.tsx")
  check("SH8 NEGATIVE (red at base: a fixed href) — the door is read from the PATH (usePathname)", /usePathname\(\)/.test(erCode))
  check("SH8 POSITIVE CONTROL: the boundary never reads a query parameter and still reports the error",
    !/useSearchParams|searchParams/.test(erCode) && /reportBoundaryError\(/.test(erCode))

  // ═══ SH9 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SH9 · a sub-menu destination the page already links to is listed once on the screen")
  const hide = fn(SB, "sidebarItemsShownOnPage")
  const comms = agentItems.find((i: any) => (i.children ?? []).some((c: any) => c.href === "/dashboard/communications"))
  const kids = (comms?.children ?? []).filter((c: any) => c.href && c.href !== "/dashboard/communications").map((c: any) => c.href as string)
  check("SH9 POSITIVE CONTROL: the agent's menu has the Communications group the finding names, with sub-pages beside its hub", kids.length >= 3, kids)
  if (hide) {
    const hidden: Set<string> = hide(agentItems, new Set(kids), "/dashboard/communications")
    check("SH9 NEGATIVE (red at base: the rail listed Inbox, AI Outreach… beside the page's own buttons to them) — on the hub, the sub-items the page links to are left out of the rail",
      kids.every((k: string) => hidden.has(k)) && !hidden.has("/dashboard/communications"), [...hidden])
    const everyKid = (comms.children ?? []).map((c: any) => c.href)
    const noneEmpty: Set<string> = hide(agentItems, new Set([...everyKid, "/dashboard/market-insights"]), "/dashboard/contacts")
    check("SH9 POSITIVE CONTROL: never a top-level item, never the current page, never a group emptied (every child on the page → all stay), nothing without page links",
      !noneEmpty.has("/dashboard/market-insights") && everyKid.every((k: string) => !noneEmpty.has(k)) && hide(agentItems, new Set(), "/dashboard/communications").size === 0, [...noneEmpty])
  } else check("SH9 sidebarItemsShownOnPage", false, absent("sidebarItemsShownOnPage"))
  const sbCode = code("app/components/layout/sidebar.tsx")
  check("SH9 NEGATIVE (red at base) — the rail reads the page's own links and skips those sub-items when it draws",
    /sidebarItemsShownOnPage\(items, usePageLinkPaths\(pathname\), activeHref\)/.test(sbCode) && /if \(depth > 0 && !!item\.href && shownOnPage\.has\(pathOf\(item\.href\)\)\) return null/.test(sbCode))
  if (fn(SB, "Sidebar")) {
    G.__SH.pathname = "/dashboard/communications"
    const html = render(h(SB.Sidebar, { navigation: { sidebarItems: agentItems, topNavItems: [], mobileBottomNav: [], commandPaletteItems: [] }, userContext: { roles: ["agent"] }, badgeCounts: {} }))
    check("SH9 POSITIVE CONTROL: before the page's links are read (first paint), every destination is still drawn — none becomes unreachable",
      kids.every((k: string) => html.includes(`href="${k}"`)), kids.filter((k: string) => !html.includes(`href="${k}"`)))
  }

  // ═══ SH10 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SH10 · a brief with nothing under any question says so once")
  const FC = await load("app/components/shell/todays-focus-card.tsx")
  if (fn(FC, "TodaysFocusCard")) {
    const base = { userId: "u", userType: "lender", brokerageId: "b", briefingDate: "2026-12-21", summary: "A quiet day.", generatedAt: "2026-12-21T00:00:00Z", priorities: [], metrics: [] }
    const quietHtml = render(h(FC.TodaysFocusCard, { brief: base }))
    const nones = (FC.OUTCOME_LENSES ?? []).map((l: any) => l.none as string)
    const shown = nones.filter((n: string) => visible(quietHtml).includes(n))
    check("SH10 POSITIVE CONTROL: the five lenses each carry a \"none\" sentence the finder can see", nones.length === 5, nones)
    check("SH10 NEGATIVE (red at base: five headings, each over its own \"Nothing…/No…\" line) — an empty brief says it ONCE, with no lens headings",
      (quietHtml.match(/data-testid="outcome-lenses-quiet"/g) ?? []).length === 1 && shown.length === 0 && !/data-outcome-lens=/.test(quietHtml), { shown, html: visible(quietHtml).slice(0, 300) })
    const one = render(h(FC.TodaysFocusCard, { brief: { ...base, priorities: [{ id: "call-1", title: "Call Bea", body: "b", severity: "low" }] } }))
    check("SH10 POSITIVE CONTROL (wave158-k §F holds): with one item the five questions all stay, each saying in words when it has nothing",
      (one.match(/data-outcome-lens="/g) ?? []).length === 5 && /Nothing is waiting on your decision/.test(visible(one)) && !/outcome-lenses-quiet/.test(one))
  } else check("SH10 TodaysFocusCard", false, FC?.__err)

  // ═══ SH11 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SH11 · a disabled Button is legible and plainly not the enabled look (computed from the tokens, light and dark)")
  const btn = code("app/components/ui/button.tsx")
  const baseClasses = /cva\(\s*"([^"]+)"/.exec(btn)?.[1] ?? ""
  // Only the `variant: { … }` block — the `size` block has a `default:` key too, which must not overwrite the variant's.
  const variantBlock = btn.slice(btn.indexOf("variant: {"), btn.indexOf("size: {"))
  const variants = Object.fromEntries([...variantBlock.matchAll(/^\s*(default|destructive|outline|secondary|ghost|link):\s*'([^']*)'/gm)].map((m) => [m[1], m[2]]))
  const themes = { light: rootTokens, dark: { ...rootTokens, ...tokenBlock(/\n\.dark\s*\{/g) } }
  const tok = (t: Record<string, string>, name: string): RGB | null => (name === "white" ? { r: 255, g: 255, b: 255 } : t[name] ? parseColor(t[name]) : null)
  /** What a disabled button of this variant paints, from its classes: the disabled: overrides first, then the variant's own. */
  function disabledLook(variant: string, theme: "light" | "dark") {
    const t = themes[theme], v = variants[variant] ?? ""
    const card = tok(t, "card") ?? tok(t, "background")!
    const opacity = (() => { const m = /disabled:opacity-(\d+)/.exec(baseClasses); return m ? Number(m[1]) / 100 : 1 })()
    const pick = (prop: "bg" | "text" | "border"): { name: string; alpha: number } | null => {
      const over = [...baseClasses.matchAll(new RegExp(`disabled:${prop === "border" ? "ring" : prop}-([a-z-]+)!?(?:\\s|$)`, "g"))].map((m) => m[1]).find((n) => !/^(inset|offset|none)$/.test(n))
      if (over) return { name: over, alpha: 1 }
      const classes = v.split(/\s+/)
      const find = (pre: string) => classes.map((c) => new RegExp(`^${pre}${prop}-([a-z-]+)(?:/(\\d+))?$`).exec(c)).find(Boolean)
      const m = (theme === "dark" ? find("dark:") : null) ?? find("")
      if (m) return { name: m[1], alpha: m[2] ? Number(m[2]) / 100 : 1 }
      if (prop === "border" && classes.includes("border")) return { name: "border", alpha: 1 }
      return null
    }
    const bgP = pick("bg"), fgP = pick("text"), edgeP = pick("border")
    const fill = bgP ? blend(tok(t, bgP.name)!, bgP.alpha, card) : card
    const ink = fgP ? tok(t, fgP.name)! : tok(t, "foreground")!
    const shown = (c: RGB) => blend(c, opacity, card)
    const edge = edgeP ? shown(blend(tok(t, edgeP.name)!, edgeP.alpha, fill)) : shown(fill)
    return { text: contrast(shown(ink), shown(fill)), edge: contrast(edge, card), fill: shown(fill) }
  }
  const rows: Array<Record<string, unknown>> = []
  for (const theme of ["light", "dark"] as const) for (const variant of Object.keys(variants)) {
    const d = disabledLook(variant, theme)
    rows.push({ theme, variant, text: Number(d.text.toFixed(2)), edge: Number(d.edge.toFixed(2)) })
  }
  console.log(`  · disabled contrast (text on fill / edge on card): ${rows.map((r) => `${r.theme} ${r.variant} ${r.text}/${r.edge}`).join("; ")}`)
  check("SH11 POSITIVE CONTROL: six variants (the primary's own fill, not the size block's) and both themes' tokens are read; the enabled primary's label is ≥ 4.5:1 on its fill",
    Object.keys(variants).length === 6 && /\bbg-primary\b/.test(variants.default ?? "") && !!tok(themes.dark, "muted") && contrast(tok(themes.light, "primary-foreground")!, tok(themes.light, "primary")!) >= 4.5, Object.keys(variants))
  check("SH11 NEGATIVE (red at base: opacity-50 left the disabled primary's label ≈2.8:1 and the outline's border ≈1.1:1) — every variant, disabled, in both themes: text ≥ 3:1 on its fill and the control's edge ≥ 3:1 on the card",
    rows.length === 12 && rows.every((r) => (r.text as number) >= 3 && (r.edge as number) >= 3), rows.filter((r) => (r.text as number) < 3 || (r.edge as number) < 3))
  const primaryDisabled = disabledLook("default", "light").fill
  check("SH11 NEGATIVE (red at base: the disabled primary was the primary navy at half strength) — a disabled primary is not the enabled fill: no primary color, no shadow, no pointer",
    contrast(primaryDisabled, tok(themes.light, "primary")!) >= 3 && /disabled:shadow-none/.test(baseClasses) && /disabled:pointer-events-none/.test(baseClasses), baseClasses.slice(0, 300))

  // ═══ SH12 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SH12 · a team lead's hub: their team's people, the brokerage's plan labelled as such — and never the brokerage's invoices")
  const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
  const BA = id("1", 1), L1 = id("2", 1), T1 = id("3", 1), U_OWN = id("4", 1), U_LEAD = id("4", 2), U_AG1 = id("4", 3), U_AG2 = id("4", 4), TIER = id("6", 1)
  const iso = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString()
  const world = (): MemClient => {
    const u = (uid: string, t: string, first: string, extra: Row = {}) => ({ id: uid, brokerage_id: BA, user_type: t, first_name: first, last_name: "Harbor", email: `${first.toLowerCase()}@harbor.test`, status: "active", deleted_at: null, platform_role: null, location_id: L1, team_id: null, ...extra })
    const db = memSupabase({
      brokerages: [{ id: BA, name: "Harbor Realty", plan_tier: "brokerage", billing_metadata: { provisioning: { owner_user_id: U_OWN } } }],
      locations: [{ id: L1, brokerage_id: BA, name: "Harbor Office", status: "active", managing_broker_user_id: null, seat_cap: null }],
      teams: [{ id: T1, brokerage_id: BA, name: "Harbor Team", location_id: L1, team_lead_id: U_LEAD, deleted_at: null }],
      users: [u(U_OWN, "broker_owner", "Olivia"), u(U_LEAD, "team_lead", "Lena", { team_id: T1, location_id: null }), u(U_AG1, "agent", "Ann", { team_id: T1 }), u(U_AG2, "agent", "Ben")],
      user_role_assignments: [], organization_members: [], user_invitations: [],
      agents: [{ id: id("9", 1), user_id: U_AG1, brokerage_id: BA, is_active: true, team_id: T1 }, { id: id("9", 2), user_id: U_AG2, brokerage_id: BA, is_active: true }, { id: id("9", 3), user_id: U_LEAD, brokerage_id: BA, is_active: true, team_id: T1 }],
      subscription_tiers: [{ id: TIER, tier_name: "brokerage", is_active: true, max_agents: 7, seat_package_size: 5, seat_package_price_cents: 12_500, stripe_seat_price_id: "price_fixture", monthly_price_cents: 49_900 }],
      subscriptions: [{ id: id("5", 1), brokerage_id: BA, status: "active", tier_id: TIER, stripe_subscription_id: "sub_fixture", seat_packages: 0, extra_seats: 0, custom_seat_limit: null, current_period_start: iso(-10), current_period_end: iso(20), cancel_at: null, updated_at: iso(-10) }],
      billing_invoices: [{ id: id("7", 1), brokerage_id: BA, invoice_date: iso(-10).slice(0, 10), amount_cents: 432_109, status: "paid", pdf_url: null }],
      agent_action_ledger: [], superadmin_audit_log: [], activities: [],
    }, { stampCreatedAt: true, uuidIds: true })
    ;(db as any).auth = { getUser: async () => ({ data: { user: G.__SH.user }, error: null }) }
    return db
  }
  const FIGURE = /4,321\.09|432109/
  const BL = await load("app/actions/billing.ts")
  const billingView = fn(BL, "getBillingAdminAction"), seatDoor = fn(BL, "getSeatLedgerAction")
  if (billingView && seatDoor) {
    G.__SH.db = world(); G.__SH.service = null
    G.__SH.user = { id: U_OWN, email: "olivia@harbor.test" }
    const ownerView = await quiet(() => billingView())
    G.__SH.user = { id: U_LEAD, email: "lena@harbor.test" }
    const leadView = await quiet(() => billingView())
    const leadLedger = await quiet(() => seatDoor())
    check("SH12 POSITIVE CONTROL: the owner (the books' keeper) is still sent the brokerage's invoice, and the figure finder sees it",
      ownerView?.ok === true && ownerView.invoices?.length === 1 && FIGURE.test(JSON.stringify(ownerView.invoices.map((i: any) => (i.amountCents / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })))), ownerView?.error ?? ownerView?.__threw ?? ownerView?.invoices)
    check("SH12 NEGATIVE (red at base: the team lead was sent the brokerage's invoices) — the plan door serves a team lead the plan but NOT the books: no invoice is read for them, and the view says they are withheld",
      leadView?.ok === true && (leadView.invoices ?? []).length === 0 && leadView.invoicesWithheld === true && !FIGURE.test(JSON.stringify(leadView)), leadView?.error ?? leadView?.__threw ?? { invoices: leadView?.invoices, withheld: leadView?.invoicesWithheld })
    check("SH12 POSITIVE CONTROL: the team lead's seat ledger is their own team (themselves and Ann), never Ben in another part of the brokerage",
      leadLedger?.ok === true && leadLedger.scope === "scoped" && (leadLedger.ledger?.rows ?? []).every((r: any) => [U_LEAD, U_AG1].includes(r.userId)) && (leadLedger.ledger?.rows ?? []).some((r: any) => r.userId === U_AG1),
      leadLedger?.error ?? leadLedger?.__threw ?? leadLedger?.ledger?.rows?.map((r: any) => r.userId))
    const UM = await load("app/settings/users/users-management-client.tsx")
    if (fn(UM, "BusinessAdminHub") && leadLedger?.ok && leadView?.ok) {
      G.__SH.pathname = "/settings/users"
      const board = { ok: true, aggregate: false, offices: [], teams: [{ id: T1, name: "Harbor Team" }], roles: [] }
      const hub = visible(render(h(UM.BusinessAdminHub, { ledger: leadLedger, billing: leadView, board, viewerId: U_LEAD, tenantName: "Harbor Realty", notCountedIds: [] })))
      check("SH12 NEGATIVE (red at base) — the team lead's hub names their team, labels the plan as Harbor Realty's, says who keeps the invoices, and offers no office structure",
        /Settings · Harbor Team \(Harbor Realty\)/.test(hub) && /Harbor Realty's plan/.test(hub) && /Invoices are kept by Harbor Realty's owner or billing admin\./.test(hub) && !FIGURE.test(hub) && !/Office billing|Lead routing/.test(hub), hub.slice(0, 900))
    } else check("SH12 BusinessAdminHub render", false, UM?.__err ?? absent("BusinessAdminHub"))
  } else check("SH12 billing doors", false, BL?.__err ?? absent("getBillingAdminAction"))

  // ═══ SH13 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SH13 · the brand's phone is the agent's own first, then the team's, then the brokerage's")
  const BC = await load("lib/branding/resolve-brand-context.ts")
  const reads: Array<{ table: string; cols: string }> = []
  const fakeSvc = (rows: Record<string, Row | null>) => ({
    from(table: string) {
      const q: any = {
        select(cols: string) { reads.push({ table, cols }); return q }, eq() { return q }, in() { return q }, order() { return q }, limit() { return q },
        maybeSingle: async () => ({ data: rows[table] ?? null, error: null }), single: async () => ({ data: rows[table] ?? null, error: null }),
        then(res: any, rej: any) { return Promise.resolve({ data: rows[table] ? [rows[table]] : [], error: null }).then(res, rej) },
      }
      return q
    },
  })
  const brokerage = { name: "Emerald Coast Realty", logo_url: null, primary_color: null, website: null, phone: "(850) 555-9999", license_number: null, license_state: null }
  const agentRow = (extra: Row) => ({ id: "a-1", photo_url: null, license_number: null, license_state: null, location_id: null, phone_office: null, phone_mobile: null, users: { first_name: "Jordan", last_name: "Lee", location_id: null, phone: "(850) 555-0101" }, ...extra })
  const phoneFor = async (agent: Row | null) => {
    G.__SH.service = fakeSvc({ brokerages: brokerage, agents: agent })
    const r = await quiet(() => BC.resolveBrandContext({ brokerageId: "b-1", agentUserId: agent ? "u-jordan" : null }))
    G.__SH.service = null
    return r?.display?.phone ?? r?.__threw ?? null
  }
  if (fn(BC, "resolveBrandContext")) {
    const own = await phoneFor(agentRow({}))
    check("SH13 NEGATIVE (red at base: the brokerage's (850) 555-9999 printed as Jordan's) — an agent with no office line prints their OWN number, not the brokerage's",
      own === "(850) 555-0101", own)
    const office = await phoneFor(agentRow({ phone_office: "(850) 555-0202" })), none = await phoneFor(agentRow({ users: { first_name: "Jordan", last_name: "Lee", location_id: null, phone: "  " } })), noAgent = await phoneFor(null)
    check("SH13 POSITIVE CONTROL: an office line still comes first; an agent with no number of their own (a blank is not a number) and a brokerage piece fall to the brokerage's",
      office === "(850) 555-0202" && none === "(850) 555-9999" && noAgent === "(850) 555-9999", { office, none, noAgent })
    const agentRead = reads.find((r) => r.table === "agents")?.cols ?? ""
    const embed = /users\(([^)]*)\)/.exec(agentRead)?.[1]?.split(",").map((c) => c.trim()) ?? []
    const top = agentRead.replace(/,?\s*users\([^)]*\)/, "").split(",").map((c) => c.trim()).filter(Boolean)
    check("SH13 POSITIVE CONTROL (PGRST204): every column the agents read names — its own and the users(...) embed's — exists in the live schema snapshot",
      embed.length > 0 && top.length > 0 && embed.every((c) => SCHEMA_SNAPSHOT.users?.includes(c)) && top.every((c) => SCHEMA_SNAPSHOT.agents?.includes(c)), { embed, top })
  } else check("SH13 resolveBrandContext", false, BC?.__err)

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_SH_PASS" : "WAVE159_SH_FAIL")
  console.log("BLIND SPOTS: SH3, SH4 (initial-viewport occlusion by the fixed mic), SH6 and the settings tenant line (SH2) are held by stripped-source rules and still need a capture; SH9's page-link reader runs only in a browser (its pure rule is driven here); SH11 computes token contrast, not antialiased pixels.")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_SH_FAIL"); process.exit(1) })
