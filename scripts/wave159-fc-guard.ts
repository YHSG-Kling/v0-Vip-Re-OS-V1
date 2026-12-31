#!/usr/bin/env tsx
/**
 * scripts/wave159-fc-guard.ts (npm run test:wave159-fc) — WAVE 159 · ROUND QZ · LANE FC: the SHARED shell, the sign-in page and
 * the denial pattern, which cost every screen points with the round-QZ reviewer.
 *
 * WHAT IT PROVES, by driving the product's own modules (never a copy of them):
 *   A. THE DENIAL — RoleGateNotice renders the centred card: the page's <h1>, one sentence, one primary link at least 44 px tall
 *      to the person's own work (data-role-gate); app/globals.css hides the header's scope chip while one is on the page (the
 *      compiled rule). POSITIVE CONTROL: the finder refuses the round-QZ shape (two small <p>, an inline link, no heading).
 *   B. THE COMMAND CENTER IN THE MENU — the page's entry rule asked once (lib/kernel/command-center-entry.ts) over an in-memory
 *      tenant for every seat shape; the badge route (app/api/dashboard/badge-counts/route.ts, driven for real with the session
 *      and service clients stubbed) hands the verdict to the shell; withoutRefusedCommandCenter drops the item for a refused or
 *      unanswered seat (fail closed); the page's gate and the kernel rule hold the same clauses (parity until the page calls it).
 *   C. WHOSE WORKSPACE — the same route returns the session tenant's name, the one office's or team's name (never a parameter;
 *      a refused read is null, never a guess); navScopeChip names it; the rail renders the tenant's name.
 *   D. THE LAUNCHER DOCK — the compiled stylesheet docks every launcher above the bottom nav below lg, side by side (never
 *      stacked); the bottom nav marks itself; each launcher reads the dock (POSITIVE CONTROL: the finder flags the round-QZ
 *      hard-coded corners); the header's AI button and the voice long-press now reach the panel (they toggled a boolean no
 *      panel read — red at base).
 *   E. SIGN-IN — one <h1> naming the product once, no subtitle repeating it, the newcomer line, sentence case.
 *   F. THE ONE PLURAL HELPER — lib/utils.ts pluralize / pluralNoun, read by the scope words.
 *   G. THE CAPTURE START SCRIPT — scripts/preview/start-dev.sh clears Turbopack's dev cache (.next/dev) before next dev
 *      starts (POSITIVE CONTROL: the finder refuses the script without that line, and with it only as a comment).
 *
 * Red at base:  W159FC_ROOT=<the round-QZ base tree> NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fc-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fc-guard.ts
 * Last lines:   N passed, M failed · WAVE159_FC_PASS | WAVE159_FC_FAIL · BLIND SPOTS
 *   H. A CAPTURE STOPS ONLY ITS OWN DEV SERVER (wave 160): two stand-in servers, one stopped, one left running.
 * Writes only temporary directories it removes.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, mkdtempSync, writeFileSync, rmSync, realpathSync } from "node:fs"
import { tmpdir } from "node:os"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { execFileSync, spawn } from "node:child_process"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase } from "./in-memory-supabase"

const ROOT = process.env.W159FC_ROOT || process.cwd()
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

// ── seams: modules load from ROOT; Next-only specifiers and the Supabase clients are stubbed; server actions are stubbed ──────
const G = globalThis as any
G.__FC = { React: null as any, session: null as any, service: null as any }
const S = "globalThis.__FC"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/server": "export const NextResponse = { json(body, init) { return { status: (init && init.status) || 200, body, async json() { return body } } } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/admin/learning-approvals'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }",
  "@/lib/supabase/server": `export async function createClient() { return ${S}.session }; export { createClient as createServerClient }`,
  "@/lib/supabase/service": `export function createServiceClient() { return ${S}.service }`,
  "@/lib/supabase/client": `export function createClient() { return { auth: { async getSession() { return { data: { session: null } } }, async getUser() { return { data: { user: null } } }, onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } } } } } }`,
}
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
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim()
const quiet = async (f: () => Promise<any>): Promise<any> => { const e = console.error; console.error = () => {}; try { return await f() } finally { console.error = e } }

// ── the tenant the route and the entry rule read (in memory) ────────────────────────────────────────────────────────────────
const B = "b-larkhaven", L1 = "loc-harbor", L2 = "loc-summit", T1 = "team-coastline"
const tenantSeed = () => ({
  users: [
    { id: "u-agent", brokerage_id: B, user_type: "agent", platform_role: null, location_id: L1 },
    { id: "u-broker", brokerage_id: B, user_type: "broker", platform_role: null, location_id: null },
    { id: "u-lead", brokerage_id: B, user_type: "team_lead", platform_role: null, location_id: L1 },
  ],
  brokerages: [{ id: B, name: "Larkhaven Realty Group", plan_tier: "multi_location", billing_metadata: null }],
  locations: [
    { id: L1, brokerage_id: B, name: "Harbor", status: "active", managing_broker_user_id: "u-broker" },
    { id: L2, brokerage_id: B, name: "Summit", status: "active", managing_broker_user_id: null },
  ],
  teams: [{ id: T1, brokerage_id: B, name: "Coastline Collective", location_id: L1, team_lead_id: "u-lead", deleted_at: null }],
  organization_members: [],
})

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__FC.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }

  // ═══ A ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · the denial is a page: a heading, one sentence, one primary way to the person's own work")
  const RG = await load("app/components/shared/role-gate-notice.tsx")
  /** The finder: a centred card holding an <h1> that names the surface, exactly one sentence, one link at least 44 px tall. */
  const deniesWell = (html: string, surface: string, linkText: string, href: string) => {
    const link = html.match(/<a\b[^>]*>([^<]*)<\/a>/g) ?? []
    const primary = link.find((a) => a.includes(`>${linkText}<`))
    return /data-role-gate=""/.test(html) && new RegExp(`<h1\\b[^>]*>[^<]*${surface}[^<]*</h1>`).test(html)
      && (html.match(/<p\b/g) ?? []).length === 1 && link.length === 1 && !!primary && primary.includes(`href="${href}"`) && /\bmin-h-touch\b/.test(primary)
      && /\bjustify-center\b/.test(html) && /\btext-center\b/.test(html)
  }
  const ROUND_QZ_SHAPE = '<div class="p-6 max-w-lg space-y-2"><p class="text-sm font-medium">The Command Center is a brokerage-level surface</p><p class="text-sm text-muted-foreground">It is visible to brokerage admins and team leads. Your own work is on your <a class="text-primary underline underline-offset-2" href="/dashboard">dashboard</a>.</p></div>'
  check("A NEGATIVE POSITIVE CONTROL: the finder refuses the round-QZ denial (two small <p>, an inline underlined word, no heading)", !deniesWell(ROUND_QZ_SHAPE, "The Command Center", "dashboard", "/dashboard"))
  if (fn(RG, "RoleGateNotice")) {
    const html = render(h(RG.RoleGateNotice, { surface: "The Command Center", audience: "brokerage admins and team leads" }))
    check("A POSITIVE RoleGateNotice renders the centred card: <h1> naming the surface, one sentence, the ONE primary link \"Go to your dashboard\" (min-h-touch = 44 px) — data-role-gate on it",
      deniesWell(html, "The Command Center", "Go to your dashboard", "/dashboard") && /It is open to brokerage admins and team leads\./.test(visible(html)), html.slice(0, 700))
    const own = render(h(RG.RoleGateNotice, { surface: "This page", audience: "brokerage admins", fallbackHref: "/dashboard/admin/ai-identity", fallbackLabel: "brokerage AI identity page" }))
    check("A POSITIVE a caller's own fallback (the agent AI-identity page's) becomes the button: \"Go to your brokerage AI identity page\" → its href",
      deniesWell(own, "This page", "Go to your brokerage AI identity page", "/dashboard/admin/ai-identity"), own.slice(0, 400))
  } else for (const n of ["card", "fallback"]) check(`A POSITIVE RoleGateNotice — ${n}`, false, absent(`RoleGateNotice ${RG.__err ?? ""}`))
  const callers = ((): string[] => { try { return execFileSync("grep", ["-rl", "--include=*.tsx", "RoleGateNotice", "app"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean) } catch { return [] } })()
  const PROPS = new Set(["surface", "audience", "fallbackHref", "fallbackLabel", "viewerRole", "elsewhere"]) // PIN MOVED, RULE KEPT (round QZ, lane FR-A): the card takes two optional props now; a caller still passes only what it takes
  const badCallers = callers.filter((f) => f !== "app/components/shared/role-gate-notice.tsx").filter((f) => {
    const uses = [...code(f).matchAll(/<RoleGateNotice\b([^>]*)>/g)]
    return uses.some((m) => { const names = [...m[1].matchAll(/(?:^|\s)([a-zA-Z]+)=/g)].map((x) => x[1]); return !names.includes("surface") || !names.includes("audience") || names.some((n) => !PROPS.has(n)) })
  })
  check(`A POSITIVE every caller still passes only the four props the card takes (${callers.length - 1} callers; none broken)`, callers.length > 10 && badCallers.length === 0, badCallers)
  let compiled = ""
  try {
    const tw = await import("@tailwindcss/node")
    const c = await (tw as any).compile(readFileSync(join(ROOT, "app/globals.css"), "utf8"), { base: join(ROOT, "app"), onDependency: () => {} })
    compiled = c.build(["min-h-touch", "lg:hidden", "flex"])
  } catch (e) { compiled = `COMPILE FAILED ${String((e as Error).message).slice(0, 200)}` }
  const CHIP_RULE = /body:has\(\[data-role-gate\]\)\s*\[data-scope-chip\]\s*\{\s*display:\s*none\s*!important;?\s*\}/
  check("A NEGATIVE POSITIVE CONTROL: the chip-rule finder recognises the rule in a specimen and refuses one that hides something else",
    CHIP_RULE.test("body:has([data-role-gate]) [data-scope-chip] { display: none !important; }") && !CHIP_RULE.test("body:has([data-role-gate]) [data-floating-launcher] { display: none !important; }"))
  check("A POSITIVE on a denial the header's scope chip is hidden (\"Your own work\" above a page that shows none of it) — the rule survives the Tailwind build, and the chip carries the marker it keys on",
    CHIP_RULE.test(compiled) && /data-scope-chip=\{chip\.state\}/.test(code("app/components/layout/header.tsx")), compiled.slice(0, 160))
  check("A POSITIVE min-h-touch is the 44 px touch target in the compiled sheet", /\.min-h-touch\s*\{\s*min-height:\s*(?:var\(--spacing-touch\)|var\(--touch-target\)|44px)/.test(compiled) && /--touch-target:\s*44px/.test(raw("app/globals.css")))

  // ═══ B ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · the menu never offers the Command Center to a seat the page refuses — the page's own rule, asked once")
  const CCE = await load("lib/kernel/command-center-entry.ts")
  if (fn(CCE, "resolveCommandCenterEntry")) {
    const ask = async (seed: any, userId: string, userType: string, opts: any = {}, memOpts: any = {}) => (await quiet(() => CCE.resolveCommandCenterEntry(memSupabase(seed, memOpts), { userId, userType, platformRole: null, brokerageId: seed.brokerages?.[0]?.id ?? B }, opts))).mayEnter
    const tier = (plan_tier: string | null, extra: any = {}) => ({ ...tenantSeed(), brokerages: [{ id: B, name: "Larkhaven Realty Group", plan_tier, billing_metadata: null }], locations: [{ id: L1, brokerage_id: B, name: "Harbor", status: "active", managing_broker_user_id: null }], ...extra })
    const verdicts = {
      agentMulti: await ask(tenantSeed(), "u-agent", "agent"),
      brokerQuick: await ask(tenantSeed(), "u-broker", "broker", { quick: true }),
      leadMulti: await ask(tenantSeed(), "u-lead", "team_lead"),
      soloAgent: await ask(tier("solo_agent"), "u-agent", "agent"),
      teamLeadOnTeamTier: await ask(tier("team", { teams: [{ id: T1, brokerage_id: B, name: "Coastline Collective", location_id: L1, team_lead_id: "u-agent", deleted_at: null }] }), "u-agent", "agent"),
      teamMemberOnTeamTier: await ask(tier("team"), "u-agent", "agent"),
      nullTier: await ask(tier(null), "u-agent", "agent"),
      refusedTier: await ask(tier("solo_agent"), "u-agent", "agent", {}, { refuse: { brokerages: "permission denied for table brokerages" } }),
    }
    check("B POSITIVE the entry rule ADMITS the roster seat (broker, quick), the team lead, a solo shop's agent and a team tier's team lead (teams.team_lead_id)",
      verdicts.brokerQuick && verdicts.leadMulti && verdicts.soloAgent && verdicts.teamLeadOnTeamTier, verdicts)
    check("B NEGATIVE the entry rule REFUSES the multi-office tenant's agent, a team tier's non-lead, a NULL tier and a REFUSED tier read (fail closed — none decays to solo_agent)",
      !verdicts.agentMulti && !verdicts.teamMemberOnTeamTier && !verdicts.nullTier && !verdicts.refusedTier, verdicts)
  } else for (const n of ["admits", "refuses"]) check(`B the entry rule — ${n}`, false, absent(`lib/kernel/command-center-entry.ts ${CCE.__err ?? ""}`))
  // parity: until the page calls the rule, its inline gate must hold the same clauses (or call it)
  // comments stripped, strings KEPT (the clauses name columns in strings: .eq("team_lead_id", …))
  const pageGate = (() => { const c = code("app/dashboard/admin/command-center/page.tsx"); const i = c.indexOf("mayEnter"); return i < 0 ? "" : c.slice(i, c.indexOf("RoleGateNotice", i) > 0 ? c.indexOf("RoleGateNotice", i) : i + 4000) })()
  const kernelRule = code("lib/kernel/command-center-entry.ts")
  const CLAUSES = [/isAdminOrBroker\(/, /multiLocation\s*&&[^\n]*kind\s*!==/, /team_lead_id/, /planTierRefused/]
  const parity = /= await resolveCommandCenterEntry\(/.test(code("app/dashboard/admin/command-center/page.tsx")) || CLAUSES.every((re) => re.test(pageGate) && re.test(kernelRule))
  check("B POSITIVE the page's gate and the kernel rule hold the same clauses — roster, multi-office scope, team lead, refused tier — or the page calls the rule (parity; the page is the Command Center lane's)",
    parity && kernelRule.length > 0, CLAUSES.map((re) => `${re}: page ${re.test(pageGate)} kernel ${re.test(kernelRule)}`))
  const NAV = await load("app/config/navigation-config.ts")
  if (fn(NAV, "withoutRefusedCommandCenter") && fn(NAV, "getNavigationForRole")) {
    const agentNav = NAV.getNavigationForRole(["agent"])
    const has = (nav: any) => JSON.stringify([nav.sidebarItems, nav.topNavItems, nav.mobileBottomNav, nav.commandPaletteItems]).includes('"id":"command-center"')
    check("B POSITIVE CONTROL: the agent's menu as configured DOES list the Command Center (the defect's precondition — tier parity puts it there)", has(agentNav))
    check("B POSITIVE refused (false), unanswered (undefined) and failed (null) each drop it from every list — sidebar, top, bottom, palette; admitted (true) keeps the menu as it is",
      !has(NAV.withoutRefusedCommandCenter(agentNav, false)) && !has(NAV.withoutRefusedCommandCenter(agentNav, undefined)) && !has(NAV.withoutRefusedCommandCenter(agentNav, null)) && NAV.withoutRefusedCommandCenter(agentNav, true) === agentNav)
    const kept = NAV.withoutRefusedCommandCenter(agentNav, false)
    const count = (nav: any) => JSON.stringify(nav.sidebarItems).split('"href"').length
    check("B NEGATIVE nothing else leaves the menu (only the one item, with its link)", count(agentNav) - count(kept) === 1, { before: count(agentNav), after: count(kept) })
  } else for (const n of ["control", "drop", "only"]) check(`B withoutRefusedCommandCenter — ${n}`, false, absent(`withoutRefusedCommandCenter ${NAV.__err ?? ""}`))
  const shell = code("app/components/layout/app-shell.tsx")
  const SHELL_WIRED = /scopeNavigation\(\s*getNavigationForRole\(/
  // PIN MOVED, RULE KEPT (wave 159 · round QZ · pass 9 · lane WS): the shell now also hands the filter the path it is on, so the
  // Command Center item stays on its own page while the verdict is pending (scripts/wave159-ws-guard.ts A1). Same verdict, same
  // ONE scoped menu; the optional third argument is the only thing this pin now admits.
  const APPLIES = /withoutRefusedCommandCenter\(\s*scopedNavigation\s*,\s*badgeCounts\?\.command_center\s*(?:,\s*pathname\s*)?\)/
  check("B NEGATIVE POSITIVE CONTROL: the wiring finder refuses the round-QZ shell (the scoped menu used as is)", !APPLIES.test("const { navigation, notice: scopeNotice } = scopeNavigation(getNavigationForRole(heldRoles), x)"))
  check("B POSITIVE the shell applies the route's verdict to the ONE scoped menu (sidebar, drawer, bottom bar and header all read it)", SHELL_WIRED.test(shell) && APPLIES.test(shell) && /const navigation = withoutRefusedCommandCenter\(/.test(shell))

  // the badge route, driven for real
  const ROUTE = await load("app/api/dashboard/badge-counts/route.ts")
  const callRoute = async (userId: string, sessionOpts: any = {}) => {
    const session = memSupabase(tenantSeed(), sessionOpts) as any
    session.auth = { async getUser() { return { data: { user: { id: userId } }, error: null } } }
    G.__FC.session = session
    G.__FC.service = memSupabase(tenantSeed())
    const res = await quiet(() => ROUTE.GET())
    return (res as any)?.body ?? {}
  }
  if (fn(ROUTE, "GET")) {
    const agent = await callRoute("u-agent"), broker = await callRoute("u-broker"), lead = await callRoute("u-lead")
    const refused = await callRoute("u-agent", { refuse: { brokerages: "permission denied for table brokerages" } })
    check("B POSITIVE the badge route hands the shell the page's verdict from the SESSION: the multi-office agent false, the office broker true, the team lead true",
      agent.command_center === false && broker.command_center === true && lead.command_center === true, { agent: agent.command_center, broker: broker.command_center, lead: lead.command_center })
    section("C · whose workspace this is — the session tenant's name, the one office's or team's name")
    check("C POSITIVE the route returns the session tenant's name (brokerages.name of the caller's own users.brokerage_id)",
      agent.tenant_name === "Larkhaven Realty Group" && broker.tenant_name === "Larkhaven Realty Group", { agent: agent.tenant_name })
    check("C POSITIVE the office broker's one office is named (\"Harbor\", the chip said \"One office\"); the team lead's team is named (\"Coastline Collective\" — they had no chip); the agent has no scope name",
      broker.scope_name === "Harbor" && lead.scope_name === "Coastline Collective" && agent.scope_name === null, { broker: broker.scope_name, lead: lead.scope_name, agent: agent.scope_name })
    check("C NEGATIVE a REFUSED tenant read names nothing (null — never a guessed name), and the other answers stand",
      refused.tenant_name === null && refused.command_center === false && Object.prototype.hasOwnProperty.call(refused, "tenant_name"), { tenant_name: refused.tenant_name, command_center: refused.command_center })
  } else for (const n of ["verdict", "tenant", "scope", "refused"]) check(`B/C the badge route — ${n}`, false, absent(`route ${ROUTE.__err ?? ""}`))
  const routeCode = tokens("app/api/dashboard/badge-counts/route.ts")
  check("C POSITIVE the route takes no parameter at all (GET()), reads no body or query — the tenant and the names come from the session",
    /export async function GET\(\)\s*\{/.test(routeCode) && !/req\.json\(|request\.json\(|searchParams|nextUrl/.test(routeCode))
  if (fn(NAV, "navScopeChip")) {
    const one = NAV.navScopeChip({ kind: "offices", narrowed: true, officeCount: 1 }, ["broker"], { scope: "Harbor" })
    const two = NAV.navScopeChip({ kind: "offices", narrowed: true, officeCount: 2 }, ["broker"], { scope: "Harbor" })
    const lead = NAV.navScopeChip(null, ["team_lead"], { scope: "Coastline Collective" })
    const noName = NAV.navScopeChip({ kind: "offices", narrowed: true, officeCount: 1 }, ["broker"])
    check("C POSITIVE the chip names the one office and the team lead's team; two offices stay a count (one name would misstate them); with no name read it says \"One office\" as before",
      one?.label === "Harbor" && two?.label !== "Harbor" && /2 offices/.test(two?.label ?? "") && lead?.label === "Coastline Collective" && noName?.label === "One office", { one, two, lead, noName })
  } else check("C navScopeChip", false, absent("navScopeChip"))
  const hdr = code("app/components/layout/header.tsx")
  check("C POSITIVE the header asks the chip with the route's name and carries the tenant's name where the rail is a drawer (below lg)",
    /navScopeChip\([^)]*\{\s*scope:\s*scopeName\s*\}\)/.test(hdr) && /data-tenant-name=""[^>]*lg:hidden[^>]*>\{tenantName\}/.test(hdr) && /scopeName=\{badgeCounts\?\.scope_name/.test(shell) && /tenantName=\{tenantName\}/.test(shell))
  const SB = await load("app/components/layout/sidebar.tsx")
  if (fn(SB, "Sidebar")) {
    const navigation = { sidebarItems: [{ id: "learning-approvals", label: "Learning Module Approvals", href: "/dashboard/admin/learning-approvals", icon: "GraduationCap" }, { id: "intel", label: "Monthly Intelligence Report", href: "/dashboard/intel", icon: "FileText" }], topNavItems: [], mobileBottomNav: [], commandPaletteItems: [] }
    const ctx = { roles: ["broker"], firstName: "Avery", lastName: "Chen" }
    const named = render(h(SB.Sidebar, { navigation, userContext: ctx, badgeCounts: {}, tenantName: "Larkhaven Realty Group" }))
    const unnamed = render(h(SB.Sidebar, { navigation, userContext: ctx, badgeCounts: {} }))
    // PIN MOVED, ASSERTION KEPT (wave 159 round QZ, lane SH — SH2): the person and the product follow the tenant on lines of their
    // own ("Avery Chen · Real Estate OS" on one wrapping line broke the product's name in two), so the pin reads the person, then
    // the product, instead of the joining " · ".
    check("C POSITIVE the rail leads with the session tenant's name (product and person follow); without a name read it leads with the product's name, as before — never a guessed tenant",
      /data-tenant-name=""[^>]*>Larkhaven Realty Group</.test(named) && /Avery Chen\s+Real Estate OS/.test(visible(named)) && !/data-tenant-name/.test(unnamed) && !/Larkhaven/.test(unnamed), visible(named).slice(0, 200))
    const labelSpan = named.match(/<span class="([^"]*)">Learning Module Approvals<\/span>/)?.[1] ?? ""
    check("C POSITIVE a long menu label WRAPS (two lines at most) instead of ending in \"…\" (\"Learning Module Approv…\")", /\bline-clamp-2\b/.test(labelSpan) && !/\btruncate\b/.test(labelSpan), labelSpan)
  } else for (const n of ["tenant", "wrap"]) check(`C Sidebar — ${n}`, false, absent(`Sidebar ${SB.__err ?? ""}`))

  // ═══ D ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · the launcher dock: above the bottom nav below lg, side by side, and the header's AI button reaches the panel")
  const DOCK = /@media\s*\(width\s*<\s*64rem\)\s*\{[\s\S]*?body:has\(\[data-mobile-bottom-nav\]\)\s*\{\s*--launcher-base:\s*calc\(5rem \+ 1px \+ env\(safe-area-inset-bottom, 0px\) \+ 1rem\)/
  const SLOT = (k: number) => new RegExp(`\\.launcher-slot-${k}\\s*\\{[^}]*position:\\s*fixed;[^}]*right:\\s*${k === 1 ? "var\\(--launcher-right\\)" : k === 2 ? "calc\\(var\\(--launcher-right\\) \\+ var\\(--launcher-step\\)\\)" : "calc\\(var\\(--launcher-right\\) \\+ 2 \\* var\\(--launcher-step\\)\\)"};[^}]*bottom:\\s*var\\(--launcher-base\\)`)
  check("D NEGATIVE POSITIVE CONTROL: the dock finder refuses a sheet with no dock (the round-QZ stylesheet's launcher rules only hide them over dialogs)",
    !DOCK.test('body:has([aria-modal="true"]) [data-floating-launcher] { display: none !important; }'))
  const step = Number(compiled.match(/--launcher-step:\s*([\d.]+)rem/)?.[1] ?? 0)
  // The RULE, not a slot count (CLAUDE.md §2 — a waypoint pin): slot 1 exists; every slot the sheet defines sits on the one
  // baseline at its own step (never stacked); past one slot, the step is wider than the widest launcher; and every slot a
  // launcher names exists in the sheet. The mic (to the header) and the setup pill (into the page's flow) left slots 2 and 3,
  // so the sheet now defines slot 1 alone (tombstone in app/globals.css).
  const slotsIn = (sheet: string) => [...new Set([...sheet.matchAll(/\.launcher-slot-(\d+)\s*\{/g)].map((m) => Number(m[1])))].sort()
  const slotsNamed = (srcs: string[]) => [...new Set(srcs.flatMap((c) => [...c.matchAll(/\blauncher-slot-(\d+)\b/g)].map((m) => Number(m[1]))))]
  const DOCK_RULE = (sheet: string, srcs: string[], stepRem: number) => slotsIn(sheet).includes(1) && slotsIn(sheet).every((k) => SLOT(k).test(sheet))
    && (slotsIn(sheet).length < 2 || stepRem >= 3.5 + 0.25) && slotsNamed(srcs).every((k) => slotsIn(sheet).includes(k))
  const okSlot1 = ".launcher-slot-1 { position: fixed; right: var(--launcher-right); bottom: var(--launcher-base); }"
  check("D NEGATIVE POSITIVE CONTROL: the dock rule refuses a STACKED second slot (same right edge, raised bottom), a launcher naming a slot the sheet lacks, and a sheet with no slot 1 — and accepts slot 1 alone",
    !DOCK_RULE(okSlot1 + " .launcher-slot-2 { position: fixed; right: var(--launcher-right); bottom: calc(var(--launcher-base) + 4rem); }", [], 4)
    && !DOCK_RULE(okSlot1, ['className="launcher-slot-2 z-40"'], 4) && !DOCK_RULE(".launcher-slot-2 { position: fixed; right: calc(var(--launcher-right) + var(--launcher-step)); bottom: var(--launcher-base); }", [], 4)
    && DOCK_RULE(okSlot1, ['className="launcher-slot-1 z-40"'], 0))
  const MBN = await load("app/components/layout/mobile-bottom-nav.tsx")
  if (fn(MBN, "MobileBottomNav")) {
    const html = render(h(MBN.MobileBottomNav, { items: [{ id: "home", label: "Home", href: "/dashboard", icon: "Home" }, { id: "more", label: "More", href: "/dashboard/more", icon: "Menu" }] }))
    check("D POSITIVE the bottom nav marks itself (data-mobile-bottom-nav) — the dock's key", /<nav\b[^>]*data-mobile-bottom-nav=""/.test(html), html.slice(0, 200))
  } else check("D MobileBottomNav marker", false, absent(`MobileBottomNav ${MBN.__err ?? ""}`))
  const CORNER = /\bfixed\b[^"`]*\b(?:right-4|right-6)\b[^"`]*\bbottom-(?:20|6)\b|\bbottom-(?:20|6)\b[^"`]*\bright-(?:4|6)\b|bottom:\s*"24px"/
  check("D NEGATIVE POSITIVE CONTROL: the corner finder flags the round-QZ launchers (the mic at fixed right-4 bottom-20, the setup pill at fixed bottom-6 right-6, the assistant at bottom 24px)",
    CORNER.test("fixed z-40 right-4 bottom-20 lg:bottom-6") && CORNER.test("fixed bottom-6 right-6 z-50 flex") && CORNER.test('bottom: "24px",'))
  const ai = code("app/components/shared/internal-ai-assistant.tsx"), mic = code("app/components/layout/floating-voice-fab.tsx"), setup = code("app/components/features/onboarding/AISetupAssistant.tsx")
  check(`D POSITIVE the compiled sheet docks the launchers ABOVE the bottom nav below lg (nav 5rem + border + home inset + 1rem gap) and holds the dock rule: slot 1, every defined slot on one baseline at its own step, never stacked, and every slot a launcher names defined (slots defined: ${slotsIn(compiled).join(", ") || "none"})`,
    DOCK.test(compiled) && DOCK_RULE(compiled, [ai, mic, setup, shell, hdr], step) && /min-h-20/.test(code("app/components/layout/mobile-bottom-nav.tsx")), { step, slots: slotsIn(compiled), named: slotsNamed([ai, mic, setup, shell, hdr]) })
  // Round-QZ screen loop: inside the shell the assistant opens from the header's button (launcher "header" — its floating
  // launcher stays for the portals). The mic moved into the header at lg and up (lane FC) and then at EVERY width (lane SE:
  // below lg, slot 1 sat on the Shopping card's right edge at 390), so it no longer floats at all. Same assertion: every
  // launcher that still floats reads the dock, and the mic is no longer one of them (it keeps no fixed position of its own).
  // Round-QZ pass 6 (lane TE): the onboarding "Setup help" pill left slot 3 for the page's own flow (at 390 it sat on the agents'
  // rows above the tab bar); what still floats from that file is the PANEL a person opens, and it reads the dock (slot 1).
  check("D POSITIVE every launcher the shell mounts reads the dock: the assistant (slot 1, the dock's variables, where it floats), the setup assistant's open panel (slot 1; its trigger is in flow, in no slot) — the voice mic floats nowhere (no launcher slot, no fixed position) — and none keeps a hard-coded corner",
    /bottom:\s*"var\(--launcher-base, 24px\)"/.test(ai) && /right:\s*"var\(--launcher-right, 24px\)"/.test(ai) && !/\blauncher-slot-\d\b/.test(mic) && !/\bfixed\b/.test(mic) && /\blauncher-slot-1\b/.test(setup) && !/\blauncher-slot-[23]\b/.test(setup)
    && ![ai, mic, setup].some((c) => CORNER.test(c)))
  // RULE MOVED BY THE OWNER (2026-12-31): "i noticed on screenshots that the ai on bottom right isn't in there. before all of
  // this, screenshots looked good". The old rule here ("nothing floats over a wide screen", 46f0547c6) was never his ruling.
  const FLOATS = (s: string, a: string) => /<PageContextAssistant\b[\s\S]*?launcher="floating"/.test(s) && !/launcher="header"/.test(s) && /launcher === "floating"/.test(a)
    && !/\blg:hidden\b[^>]*data-floating-launcher|data-floating-launcher[^>]*\blg:hidden\b/.test(a)
  const CLEARS = (s: string) => /data-launcher-clearance="" className="h-\[calc\(var\(--launcher-base\)_\+_4rem\)\] lg:h-20"/.test(s)
  check("D NEGATIVE POSITIVE CONTROL: the finder refuses the 46f0547c6 shell (launcher=\"header\") and a shell with no page-end clearance",
    !FLOATS('<PageContextAssistant role={r} userId={id} launcher="header" />', 'launcher === "floating"') && !CLEARS('<div data-launcher-clearance="" className="h-24" />'))
  const MIC_SEEN = (m: string, hd: string) => /\binline-flex\b/.test(m) && !/\b(?:hidden|lg:hidden|sm:hidden|md:hidden|lg:inline-flex|max-lg:hidden)\b/.test(m) && /\{voiceLauncher && <FloatingVoiceFAB \/>\}/.test(hd)
  check("D POSITIVE the voice mic is visible in the header at every width", MIC_SEEN(mic, hdr))
  check("D NEGATIVE POSITIVE CONTROL: the finder refuses a mic hidden below lg", !MIC_SEEN('className="hidden lg:inline-flex h-10"', "{voiceLauncher && <FloatingVoiceFAB />}"))
  // the gutter is COMPUTED from the sheet's own variables, the ones the button is sized and placed by
  const px = (sheet: string, expr: string): number => expr.replace(/^calc\((.*)\)$/, "$1").split(/\s\+\s/).reduce((n, part) => {
    const v = /^var\((--[\w-]+)\)$/.exec(part.trim())
    if (v) { const d = new RegExp(`${v[1]}:\\s*([^;]+);`).exec(sheet); return n + (d ? px(sheet, d[1].trim()) : NaN) }
    const len = /^([\d.]+)(rem|px)$/.exec(part.trim())
    return n + (len ? Number(len[1]) * (len[2] === "rem" ? 16 : 1) : NaN)
  }, 0)
  const sheet = raw("app/globals.css")
  const GUTTER = (s: string, sh: string) => /showAIAssistant \? "lg:pr-\[var\(--launcher-gutter\)\]"/.test(sh) && px(s, "var(--launcher-gutter)") >= px(s, "var(--launcher-right)") + px(s, "var(--launcher-size)")
  check("D POSITIVE the lg gutter is at least the button's offset plus its width, and the button is sized by that width",
    GUTTER(sheet, shell) && /width: "var\(--launcher-size, 52px\)"/.test(ai) && /bottom: "var\(--launcher-base/.test(ai),
    { gutter: px(sheet, "var(--launcher-gutter)"), needs: px(sheet, "var(--launcher-right)") + px(sheet, "var(--launcher-size)") })
  check("D NEGATIVE POSITIVE CONTROL: a shrunken gutter (56px, the old lg:pr-14) fails", !GUTTER(sheet.replace(/--launcher-gutter:\s*[^;]+;/, "--launcher-gutter: 3.5rem;"), shell))
  check("D POSITIVE the dashboard shell mounts the floating AI button at every width, with the page-end clearance and the lg gutter that keeps it off page controls",
    FLOATS(shell, ai) && CLEARS(shell) && !/<FloatingVoiceFAB\b/.test(shell) && /\{voiceLauncher && <FloatingVoiceFAB \/>\}/.test(hdr))
  check("D NEGATIVE the portals are unaffected: their layout mounts no shell assistant and keeps its own launcher and clearance",
    ((p) => !/launcher="header"|PageContextAssistant/.test(p) && /PortalChatLauncher/.test(p) && /data-launcher-clearance=""/.test(p))(code("app/portal/[contactId]/layout.tsx")))
  const voice = code("app/components/features/agent-assistant/voice-assistant-overlay.tsx")
  check("D POSITIVE the open voice panel sits above the AI button, never on it or on the bottom nav", /bottom-\[calc\(var\(--launcher-base\)_\+_4rem\)\]/.test(voice) && !/fixed bottom-4 right-4/.test(voice))
  // Round-QZ screen loop (QZ01): the public tenant website was captured landing on /login at every width. The proxy let it
  // through ('open'); the CLIENT shell kept its own seven-entry bypass list and pushed every signed-out visitor it did not
  // name to /login — the home-value funnel, the listing landing, the forms, the video landing, the unsubscribe page too.
  // The shell now asks the ONE public list (app/constants/auth.ts isVisitorPagePath), and serves a signed-out visitor any
  // page the proxy serves signed out (classifyProxyPath 'public' — /listings/<uuid> keeps the shell for a signed-in seat).
  const VISITOR_SHELL = (s: string) => /\|\|\s*isVisitorPagePath\(pathname\)/.test(s) && /classifyProxyPath\(pathname\)\s*===\s*'public'/.test(s)
    && /&&\s*!signedOutReadable\b/.test(s) && /if\s*\(\s*!user\s*&&\s*signedOutReadable\s*\)\s*\{\s*return\s*<>\{children\}<\/>/.test(s)
  check("D NEGATIVE POSITIVE CONTROL: the visitor finder refuses the pass-1 shell (its own bypass list, every other signed-out visitor pushed to /login)",
    !VISITOR_SHELL("const shouldBypass = bypassRoutes.some(route => pathname.startsWith(route))\nconst needsAuth = !isLoading && !user && !userContext && !shouldBypass && !pathname.startsWith('/login')\nif (!user) { return <Spinner /> }"))
  check("D POSITIVE (round-QZ screen loop) a visitor's page is never framed by the staff shell nor sent to /login: the shell bypasses isVisitorPagePath and renders any page the proxy serves signed out for a visitor with no session",
    VISITOR_SHELL(shell))
  const AUTHC = await load("app/constants/auth.ts")
  if (typeof AUTHC.isVisitorPagePath === "function" && typeof AUTHC.classifyProxyPath === "function") {
    const listingDetail = "/listings/0b6f1c2e-1111-4222-8333-444455556666"
    const visitor = ["/site/larkhaven-realty", "/team/harbor-team", "/p/jordan-ellis", "/blog/first-home", "/recruiting/larkhaven-realty", "/home-value/jordan-ellis",
      "/listing/12-harbor-way", "/forms/seller-intake", "/v/spring-reel", "/showings/feedback", "/unsubscribe", "/unsubscribe/abc123", "/privacy/request",
      "/widget/chat", "/embed/abc", "/buyer-intake/tok", "/documents/shared/tok", "/own-plan/tok", "/vendor-invite/tok", "/legal", "/trust", "/pricing"]
    const staff = ["/dashboard", "/dashboard/admin", "/past-clients", "/properties", "/vendor/dashboard", "/video-assistant", "/teams", "/settings/website", "/api/public/lead", listingDetail]
    check("D POSITIVE every visitor page sampled is a visitor page (the tenant, team and agent sites, the blog, the funnels, the unsubscribe and privacy pages, the iframes, the token links)",
      visitor.every((p) => AUTHC.isVisitorPagePath(p)), visitor.filter((p) => !AUTHC.isVisitorPagePath(p)))
    check("D NEGATIVE no staff page, no API door and not the dual-use /listings/<uuid> page is a visitor page ('/p' never claims /past-clients or /properties, '/v' never /vendor)",
      staff.every((p) => !AUTHC.isVisitorPagePath(p)), staff.filter((p) => AUTHC.isVisitorPagePath(p)))
    check("D POSITIVE /listings/<uuid> stays readable signed out (the proxy's own verdict, which the shell's signedOutReadable reads)",
      AUTHC.classifyProxyPath(listingDetail) === "public" && AUTHC.classifyProxyPath("/listings/new") === "protected")
  } else check("D visitor-page helpers load", false, absent(`app/constants/auth.ts ${AUTHC.__err ?? "isVisitorPagePath missing"}`))
  // the header's AI button (and the voice long-press) — the shell used to flip a boolean no panel read
  const SC = await load("app/components/layout/shell-context.tsx")
  const fired = (act: (shellValue: any) => void): string[] => {
    const events: string[] = []
    const prior = (globalThis as any).window
    ;(globalThis as any).window = { dispatchEvent: (e: Event) => { events.push(e.type); return true }, addEventListener() {}, removeEventListener() {} }
    try {
      let value: any = null
      const Probe = () => { value = SC.useShell(); return null }
      render(h(SC.ShellProvider, null, h(Probe)))
      if (value) act(value)
    } catch (e) { events.push(`THREW ${(e as Error).message.slice(0, 120)}`) } finally { (globalThis as any).window = prior }
    return events
  }
  check("D NEGATIVE POSITIVE CONTROL: the event probe records what a dispatcher sends", (() => { const ev: string[] = []; const w = { dispatchEvent: (e: Event) => { ev.push(e.type); return true } }; w.dispatchEvent(new Event("vip:toggle-ai-assistant")); return ev[0] === "vip:toggle-ai-assistant" })())
  if (fn(SC, "ShellProvider") && fn(SC, "useShell")) {
    const toggled = fired((v) => v.toggleAiAssistant()), closed = fired((v) => v.setAiAssistantOpen(false)), opened = fired((v) => v.setAiAssistantOpen(true))
    check("D POSITIVE the header's \"Open AI assistant\" (toggleAiAssistant) and the voice long-press (setAiAssistantOpen) reach the panel through the events it listens for — at base they flipped a boolean nobody read and sent nothing",
      toggled.includes("vip:toggle-ai-assistant") && opened.includes("vip:open-ai-assistant") && closed.includes("vip:close-ai-assistant"), { toggled, opened, closed })
  } else check("D shell events", false, absent(`shell-context ${SC.__err ?? ""}`))
  check("D POSITIVE the panel listens for all three and announces its own state (the shell mirrors it, so the mic steps beside the open panel)",
    ["vip:toggle-ai-assistant", "vip:open-ai-assistant", "vip:close-ai-assistant"].every((e) => new RegExp(`addEventListener\\("${e}"`).test(raw("app/components/shared/internal-ai-assistant.tsx")))
    && /dispatchEvent\(new CustomEvent\("vip:ai-assistant-state"/.test(raw("app/components/shared/internal-ai-assistant.tsx")) && /addEventListener\("vip:ai-assistant-state"/.test(raw("app/components/layout/shell-context.tsx")))
  // PIN MOVED, ASSERTION KEPT (wave 159 round QZ, lane SH — SH4): the clearance below lg is now the dock itself, read from the
  // dock's own --launcher-base (+ the 3.5rem launcher + a margin), so it cannot fall short of the dock as the fixed 6rem did.
  check("D POSITIVE the end of every page scrolls clear of the docked launchers below lg (clearance after the page = the dock's base + the launcher, main keeps pb-20 for the nav)",
    /data-launcher-clearance="" className="h-\[calc\(var\(--launcher-base\)_\+_4rem\)\] lg:h-20"/.test(shell) && /<main id="main-content"[^>]*pb-20 lg:pb-0/.test(shell))

  // ═══ E ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("E · sign-in: one heading naming the product once, no echo subtitle, a way in for a newcomer, sentence case")
  const LOGIN = await load("app/login/page.tsx")
  const BRAND = (await load("lib/platform/product-brand.ts")).DEFAULT_PRODUCT_BRAND?.name ?? "Real Estate OS"
  const loginWell = (html: string) => (html.match(/<h1\b/g) ?? []).length === 1 && new RegExp(`<h1\\b[^>]*>Sign in to ${BRAND}</h1>`).test(html)
    && visible(html).split(BRAND).length - 1 === 1 && !/Real Estate Operating System/.test(html)
  check("E NEGATIVE POSITIVE CONTROL: the finder refuses the round-QZ card (the name as a div title over \"Real Estate Operating System\", no heading)",
    !loginWell(`<div data-slot="card-title" class="text-2xl font-bold">${BRAND}</div><div data-slot="card-description">Real Estate Operating System</div>`))
  if (typeof LOGIN.default === "function") {
    const html = render(h(LOGIN.default))
    check("E POSITIVE the sign-in card (as the server renders it) has ONE <h1> — \"Sign in to <product>\" — with the product's mark, the name once, no subtitle repeating it",
      loginWell(html) && /aria-hidden="true"[^>]*>R<\/span>|aria-hidden="true"[^>]*>[A-Z]<\/span>/.test(html), html.slice(0, 600))
  } else check("E POSITIVE the sign-in card renders", false, absent(`login page ${LOGIN.__err ?? ""}`))
  const login = code("app/login/page.tsx")
  check("E POSITIVE one heading component for all three states (placeholder, form, Suspense fallback), the newcomer line, and sentence case on every control (\"Sign in\", \"Email & password\", \"Magic link\", \"Send magic link\")",
    (login.match(/<LoginCardHeader \/>/g) ?? []).length === 3 && /No account\? Ask your brokerage admin for an invite\./.test(login)
    && /'Sign in'/.test(login) && !/'Sign In'/.test(login) && /Email &amp; password/.test(login) && />Magic link</.test(login) && /'Send magic link'/.test(login) && !/Magic Link|Send Magic/.test(login)
    && !/CardDescription|CardTitle/.test(login))

  // ═══ F ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("F · the one plural helper (lib/utils.ts)")
  const U = await load("lib/utils.ts")
  if (fn(U, "pluralize") && fn(U, "pluralNoun")) {
    const cases: Array<[string, string]> = [[U.pluralize(1, "office"), "1 office"], [U.pluralize(2, "office"), "2 offices"], [U.pluralize(0, "deal"), "0 deals"], [U.pluralize(1200, "deal"), "1,200 deals"], [U.pluralize(2, "person", "people"), "2 people"], [U.pluralNoun(1, "team"), "team"], [U.pluralNoun(3, "team"), "teams"]]
    check("F POSITIVE pluralize / pluralNoun: 1 office, 2 offices, 0 deals, 1,200 deals, 2 people (irregular), team / teams", cases.every(([a, b]) => a === b), cases)
    check("F POSITIVE the scope words read it (navigation-config imports it; 3 offices → \"3 offices\")", /from '@\/lib\/utils'/.test(raw("app/config/navigation-config.ts")) && /pluralize\(n, 'office'\)/.test(code("app/config/navigation-config.ts")) && NAV.scopeWords?.("offices", 3)?.label === "3 offices")
  } else for (const n of ["cases", "reader"]) check(`F the plural helper — ${n}`, false, absent("pluralize / pluralNoun in lib/utils.ts"))

  // ═══ G ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("G · the capture start script clears Turbopack's dev cache before next dev starts")
  /** Shell comments are whole lines starting with '#'; the script has no inline comments after code. */
  const clearsDevCache = (sh: string) => {
    const lines = sh.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))
    const mk = lines.findIndex((l) => /^mkdir -p "\$LOGDIR"$/.test(l))
    const rm = lines.findIndex((l) => /^rm -rf "\$TREE\/\.next\/dev"$/.test(l))
    // the INVOCATION (the pgrep guard above it names "[n]ext dev" too)
    const dev = lines.findIndex((l) => /\.bin\/next dev\b|^(?:exec\s+|npx\s+)?next dev\b/.test(l))
    return mk >= 0 && rm > mk && dev > rm
  }
  const sh = raw("scripts/preview/start-dev.sh")
  check("G POSITIVE start-dev.sh removes $TREE/.next/dev (a killed server left it half-written: every GET /login answered 404) after making the log dir and before next dev starts", clearsDevCache(sh), sh.split("\n").filter((l) => /mkdir|rm -rf|next dev/.test(l)))
  const without = sh.split("\n").filter((l) => !/^\s*rm -rf "\$TREE\/\.next\/dev"\s*$/.test(l)).join("\n")
  const commented = sh.replace(/^\s*rm -rf "\$TREE\/\.next\/dev"\s*$/m, '# rm -rf "$TREE/.next/dev"')
  check("G NEGATIVE POSITIVE CONTROL: the finder refuses the script without the line, and with the line only as a comment", !clearsDevCache(without) && !clearsDevCache(commented) && without !== sh)

  section("H · a capture stops only its own dev server")
  const capture = code("scripts/preview/capture.ts")
  check("H capture.ts has no box-wide kill and restarts through the recorded server", !/pkill|killall/.test(capture) && /stopOwnDevServer\(LOG_DIR, TREE_DIR\)/.test(capture))
  check("H start-dev.sh puts next dev in its own group and records its pid", /^setsid nohup env -i /m.test(sh) && /^echo \$! > "\$LOGDIR\/next-dev\.pid"$/m.test(sh))
  if (existsSync(join(ROOT, "scripts/preview/own-dev-server.ts"))) {
    const { stopOwnDevServer } = await import(realUrl("scripts/preview/own-dev-server.ts"))
    const dirs = [0, 1, 2].map(() => mkdtempSync(join(tmpdir(), "own-dev-")))
    const [mine, other, logs] = dirs
    // stand-ins with the argv the old pattern matched ("node … next dev"), each leading its own group as start-dev.sh does
    const server = (cwd: string) => spawn("node", ["-e", "setTimeout(() => {}, 60000)", "next", "dev", realpathSync(cwd)], { cwd, detached: true, stdio: "ignore" })
    const a = server(mine), b = server(other)
    const alive = (p: { pid?: number }) => { try { return !/\) Z /.test(readFileSync(`/proc/${p.pid}/stat`, "utf8")) } catch { return false } }
    await new Promise((r) => setTimeout(r, 500))
    const none = await stopOwnDevServer(logs, mine)
    check("H NEGATIVE: with no pidfile nothing is killed and it says so", none.stopped === false && /no pidfile.*refusing to kill/.test(none.reason) && alive(a) && alive(b), none)
    writeFileSync(join(logs, "next-dev.pid"), String(b.pid))
    const foreign = await stopOwnDevServer(logs, mine)
    check("H NEGATIVE: a recorded pid running from another tree is not killed", foreign.stopped === false && alive(b), foreign)
    writeFileSync(join(logs, "next-dev.pid"), String(a.pid))
    const sleeper = spawn("sleep", ["60"], { cwd: mine, detached: true, stdio: "ignore" })
    writeFileSync(join(logs, "next-dev.pid"), String(sleeper.pid))
    await new Promise((r) => setTimeout(r, 300))
    const reused = await stopOwnDevServer(logs, mine)
    check("H NEGATIVE: a reused pid running something else from the tree is not killed", reused.stopped === false && alive(sleeper), reused)
    try { process.kill(-sleeper.pid!, "SIGKILL") } catch { /* already gone */ }
    writeFileSync(join(logs, "next-dev.pid"), String(a.pid))
    const own = await stopOwnDevServer(logs, mine)
    check("H POSITIVE: its own server is stopped and the second next dev from another directory survives", own.stopped === true && !alive(a) && alive(b), { own, a: alive(a), b: alive(b) })
    try { process.kill(-b.pid!, "SIGKILL") } catch { /* already gone */ }
    for (const d of dirs) rmSync(d, { recursive: true, force: true })
  } else check("H the own-server module exists", false)

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_FC_PASS" : "WAVE159_FC_FAIL")
  console.log(`BLIND SPOTS:
  · No browser and no running app here: the components render with react-dom/server and the stylesheet is compiled by the
    installed Tailwind; WHERE the launchers land on a 390 px screen is the integrator's capture (scripts/preview/capture.ts),
    whose new layout audit (P11 in test:preview-harness) now reports a control covered by a floating layer.
  · The header is held by source (it mounts the search, the bell and the account menu, which need the live shell); the rail,
    the denial, the bottom nav and the sign-in card are rendered.
  · The route runs against an in-memory tenant (scripts/in-memory-supabase.ts) — its RLS is not live RLS; the session client
    here is the same rows the service client sees except where a refusal is seeded.
  · The Command Center page still carries its inline copy of the entry rule (lane FA's file); B holds the two to the same
    clauses until the page calls lib/kernel/command-center-entry.ts. The command palette lists pages from its own
    getNavigationForRole and is not narrowed by the verdict.`)
  process.exit(failed === 0 ? 0 : 1)
}

void main().catch((e) => { console.log(`CRASH ${String((e as Error)?.stack ?? e).slice(0, 800)}`); console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE159_FC_FAIL"); process.exit(1) })
