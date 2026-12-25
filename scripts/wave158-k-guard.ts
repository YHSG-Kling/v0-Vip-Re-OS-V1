/**
 * WAVE 158 · LANE 158K — whole-platform UX, role scope in the navigation, the design tokens, and platform copy.
 *
 * Directive 158K (verbatim excerpts): "One responsive navigation and consistent visual language. Role-scoped menus and
 * content" · "Platform owners see cross-tenant health aggregated without customer private content; tenant owners see
 * offices; brokers one office; staff assigned authoring; customers their own portal." · "say License … never 'AI generated
 * with no effort' claims, never 'guaranteed sale' without verified authorized offer, avoid jargon like 'cadence' on
 * consumer surfaces" · "Dashboard should surface outcomes: what matters today, what AI can do, what requires my judgment,
 * where it is stuck, what value it generated". Cases: T55 (mobile and keyboard journey — the static half here; the
 * rendered half is scripts/wave158-k-journeys.ts's job, run separately) and T57 (no footer/settings copy leaks brand or
 * office data across tenants).
 *
 * DRIVES THE REAL MODULES, loaded from W158K_ROOT (default: the working tree), so the same file run against the wave's
 * base tree shows which cases were red before the lane:
 *   §A app/**\/page.tsx + app/config/navigation-config.ts   the functional inventory and the roles that reach each surface
 *   §B navigation-config scopeNavigation / navScopeFromHierarchy + lib/kernel/resolve-user-office.ts resolveViewerHierarchy
 *      over the in-memory database (an owner with a tenant grant vs an office broker in a two-office tenant)
 *   §C lib/branding/resolve-brand-context.ts resolveBrandContext over two tenants and two offices (T57)
 *   §D app/globals.css — every state-token contrast pair, light and dark, MEASURED; touch / row / type tokens; no page
 *      hard-codes what a token provides (`[44px]`, arbitrary hex colours) — each finder with a positive control
 *   §E app/components/shared/role-gate-notice.tsx SurfaceState, rendered (react-dom/server)
 *   §F app/components/shell/todays-focus-card.tsx — the five outcome questions, sorted and rendered
 *   §G the copy lexicon over user-facing strings in app/ and lib/ (stripped source, fixtures excluded), with controls
 *   §H app/actions/brokerage-transfer.ts listDealMobilityCasesAction — who reads the mobility list
 *
 * Every negative has a positive control beside it. Nothing is written inside the repository (the inventory goes to
 * os.tmpdir()); no clock-dated fixture is judged against the real clock.
 *
 * Run: NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/wave158-k-guard.ts
 * Red at base: W158K_ROOT=<base tree> NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/wave158-k-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { stripComments, blankStrings, stringLiterals } from "./strip-comments"
import { memSupabase, type MemClient } from "./in-memory-supabase"

const ROOT = process.env.W158K_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const stripped = (f: string) => stripComments(raw(f))
const quiet = async (f: () => Promise<any>): Promise<any> => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l } }

// ── THE SEAMS (data: modules read state from globalThis.__W158K) ───────────────────────────────────────────────────────────
const G = globalThis as any
G.__W158K = { db: null as any, caller: null as any, React: null as any }
const S = "globalThis.__W158K"
const STUBS: Record<string, string> = {
  "server-only": "export{}",
  "@/lib/supabase/service": `export const createServiceClient = () => ${S}.db`,
  "@/lib/auth/require-caller": `export const requireCaller = async () => ${S}.caller; export const requireCallerTenant = async () => ${S}.caller; export const requireTenantAdminOrSoloOwner = async () => ${S}.caller`,
  "@/lib/compliance/agent-readiness-gate": "export const checkAgentTransactable = async () => ({ transactable: true, blockers: [], message: null })",
  "@/lib/events/lifecycle-event-core": "export const recordLifecycleEvent = async () => ({ ok: true, eventId: 'e1', deduped: false })",
  "@/lib/kernel/manager-signals": "export const SIGNAL_HANDLERS = {}; export const consumeManagerSignals = async () => []; export const publishManagerSignal = async () => ({ ok: true, signalId: 's1' })",
  "@/lib/supabase/server": `export const createClient = async () => ({ auth: { getUser: async () => ({ data: { user: null } }) } })`,
  // next/link renders a plain anchor (the props it is handed, href flattened) — the markup a test can read.
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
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
    if (spec.startsWith("@/components/")) { const a = aliasPath(`app/components/${spec.slice("@/components/".length)}`) ?? aliasPath(`components/${spec.slice("@/components/".length)}`); if (a) return next(pathToFileURL(a).href, ctx) }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? next(pathToFileURL(a).href, ctx) : next(spec, ctx)
  },
})
const load = (p: string) => existsSync(join(ROOT, p)) ? import(pathToFileURL(join(ROOT, p)).href).catch((e) => ({ __err: String(e) } as any)) : Promise.resolve({ __err: `absent: ${p}` } as any)

function walk(dir: string, keep: (rel: string) => boolean, out: string[] = []): string[] {
  const abs = join(ROOT, dir)
  if (!existsSync(abs)) return out
  for (const n of readdirSync(abs)) {
    if (n === "node_modules" || n.startsWith(".")) continue
    const rel = `${dir}/${n}`
    const st = statSync(join(ROOT, rel))
    if (st.isDirectory()) walk(rel, keep, out)
    else if (keep(rel)) out.push(rel)
  }
  return out
}

// ids (uuid-shaped)
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const L1 = id("2", 1), L2 = id("2", 2), LB = id("2", 3), L_OFF = id("2", 4)
const U_OWN = id("a", 1), U_BRK1 = id("a", 2), U_AG1 = id("a", 3), U_AG2 = id("a", 4), U_AGB = id("a", 5), U_TC = id("a", 6), U_ADM_NOGRANT = id("a", 7)
const AG1 = id("b", 1), AG2 = id("b", 2), AGB = id("b", 3)
const TB = id("3", 1)

async function main() {
  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§A — the functional inventory: every app page, its area, and the roles whose menu reaches it")
  const nav = await load("app/config/navigation-config.ts")
  const NAV: Record<string, any> = nav.NAVIGATION_BY_ROLE ?? {}
  check("§A navigation-config loads (the ONE navigation definition)", !nav.__err && Object.keys(NAV).length > 0, nav.__err)
  const pages = walk("app", (r) => /\/page\.tsx$/.test(r))
  const routeOf = (f: string) => ("/" + f.replace(/^app\//, "").replace(/\/?page\.tsx$/, "")).split("/").filter((s) => !/^\(.*\)$/.test(s)).join("/").replace(/\/+$/, "") || "/"
  const AREAS: Array<[string, RegExp]> = [
    ["External portals (customer / vendor / lender / title)", /^\/(portal|vendor|vendor-invite|lender|title|p|v)(\/|$)/],
    ["SaaS Control Plane", /^\/dashboard\/superadmin|^\/admin(\/|$)|^\/dashboard\/admin\/(locations|users|teams|billing|seats|plans|subscription|usage|feature-governance|system)|^\/dashboard\/settings\/offices|^\/settings\/(billing|users|seats|subscription|plan)|^\/pricing|^\/dashboard\/brokerage/],
    ["Command Center", /command-center|approvals|^\/dashboard\/operations|^\/dashboard\/briefing|^\/dashboard\/coordination|^\/dashboard\/stale|^\/workflows/],
    ["Fraud Community", /fraud/],
    ["Recruiting and Talent Pipeline", /recruit|talent/],
    ["Sphere and Referrals", /referral|^\/sphere|^\/dashboard\/sphere/],
    ["Finance / CDA / Payouts", /financ|cda|payout|commission|income|wealth|credit-pipeline|ledger/],
    ["Offers / Transaction / FormWizard / E-sign", /offer|transaction|\/forms|esign|e-sign|documents|buyer-broker|coordinator|^\/tasks|compliance/],
    ["Video / Avatar & Book / Print", /video|avatar|book(?!mark)|print|business-cards|direct-mail/],
    ["Listing / CMA / Presentation", /listing|cma|presentation|open-house|home-value|properties|showings/],
    ["AI ISA / Conversations", /isa|voice|communications|inbox|chat|conversation|\/calls/],
    ["Marketing Content & Channel Studio", /marketing|campaign|social|newsletter|content|brand|^\/qr|^\/lm|^\/site|^\/embed|^\/widget|reputation|reviews|gifts/],
    ["CRM / Sphere / Buyer & Seller Journeys", /^\/crm|contacts|buyers|past-clients|lifetime-customers|journey|^\/leads|^\/search/],
    ["Acquisition & Data Intelligence", /intelligence|data-health|scrape|lead|acquisition|market-insights|patterns|analytics|insights|report/],
    ["Education / Gamification", /education|academy|coaching|leaderboard|challenge|goals|motivation|gamif|learn/],
    ["Support / Operations / Platform", /.*/],
  ]
  const areaOf = (route: string) => AREAS.find(([, re]) => re.test(route))![0]
  const navHrefs = (cfg: any): string[] => {
    const out: string[] = []
    const visit = (items: any[]) => { for (const it of items ?? []) { if (it?.href) out.push(String(it.href).split("?")[0].replace(/\/+$/, "") || "/"); if (it?.children) visit(it.children) } }
    for (const k of ["sidebarItems", "topNavItems", "mobileBottomNav", "commandPaletteItems"]) visit(cfg?.[k] ?? [])
    return out
  }
  const reaches = (href: string, route: string) => href === route || (route.startsWith(href + "/") && route.slice(href.length + 1).startsWith("["))
  const inventory = pages.map((f) => {
    const route = routeOf(f)
    const roles = Object.keys(NAV).filter((r) => navHrefs(NAV[r]).some((h) => reaches(h, route)))
    return { file: f, route, area: areaOf(route), roles }
  })
  const byArea = new Map<string, { pages: number; primary: number }>()
  for (const p of inventory) { const a = byArea.get(p.area) ?? { pages: 0, primary: 0 }; a.pages++; if (p.roles.length) a.primary++; byArea.set(p.area, a) }
  const directiveAreas = AREAS.map(([a]) => a).filter((a) => !a.startsWith("External"))
  console.log(`  · ${inventory.length} pages; ${inventory.filter((p) => p.roles.length).length} reached by at least one role's menu (the primary surfaces)`)
  for (const [a] of AREAS) { const n = byArea.get(a); console.log(`    ${a}: ${n?.pages ?? 0} pages, ${n?.primary ?? 0} in a menu`) }
  check("§A every one of the directive's 15 functional areas has at least one page in a role's menu (derived, not pinned)", directiveAreas.every((a) => (byArea.get(a)?.primary ?? 0) > 0), directiveAreas.filter((a) => !(byArea.get(a)?.primary)))
  // Duplicates: the same destination twice in ONE role's sidebar (a menu that repeats itself).
  const dupes: string[] = []
  for (const [r, cfg] of Object.entries(NAV)) {
    const seen = new Map<string, string>()
    for (const it of (cfg as any).sidebarItems ?? []) { if (!it?.href) continue; const h = String(it.href); if (seen.has(h)) dupes.push(`${r}: '${seen.get(h)}' and '${it.id}' → ${h}`); else seen.set(h, it.id) }
  }
  console.log(`  · sidebar items repeating a destination within one role: ${dupes.length}${dupes.length ? " — " + dupes.join("; ") : ""}`)
  check("§A no role's sidebar lists the same destination twice (one entry per destination)", dupes.length === 0, dupes)
  // positive control for the duplicate finder
  { const cfg = { sidebarItems: [{ id: "a", href: "/x" }, { id: "b", href: "/x" }] }; const seen = new Set<string>(); let d = 0; for (const it of cfg.sidebarItems) { if (seen.has(it.href)) d++; seen.add(it.href) } check("§A POSITIVE CONTROL — the duplicate finder recognises a repeated destination", d === 1) }
  const invPath = join(tmpdir(), "wave158-k-inventory.json")
  writeFileSync(invPath, JSON.stringify({ root: ROOT, pages: inventory.length, byArea: Object.fromEntries(byArea), duplicates: dupes, inventory }, null, 1))
  console.log(`  · inventory written to ${invPath}`)

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§B — role-scoped navigation from ONE definition (owner: every office; office broker: one office; unknown: fail closed)")
  const scopeNavigation = nav.scopeNavigation as undefined | ((n: any, s: any) => { navigation: any; notice: string | null })
  const navScopeFromHierarchy = nav.navScopeFromHierarchy as undefined | ((h: any) => any)
  check("§B navigation-config exports scopeNavigation + navScopeFromHierarchy (the scope filter over the one definition)", typeof scopeNavigation === "function" && typeof navScopeFromHierarchy === "function")
  const hier = await load("lib/kernel/resolve-user-office.ts")
  const hierWorld = (): MemClient => memSupabase({
    brokerages: [{ id: BA, name: "Harbor Realty", plan_tier: "multi_location" }, { id: BB, name: "Bayside Realty", plan_tier: "brokerage" }],
    locations: [{ id: L1, brokerage_id: BA, name: "North Office", status: "active", managing_broker_user_id: U_BRK1 }, { id: L2, brokerage_id: BA, name: "South Office", status: "active", managing_broker_user_id: null }],
    users: [
      { id: U_OWN, brokerage_id: BA, user_type: "broker_owner", location_id: null },
      { id: U_BRK1, brokerage_id: BA, user_type: "broker", location_id: L1 },
      { id: U_ADM_NOGRANT, brokerage_id: BA, user_type: "admin", location_id: null },
    ],
    organization_members: [{ id: id("8", 1), brokerage_id: BA, user_id: U_OWN, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null }],
    teams: [], team_members: [], user_role_assignments: [],
  })
  if (typeof scopeNavigation === "function" && typeof navScopeFromHierarchy === "function" && typeof hier.resolveViewerHierarchy === "function") {
    const db = hierWorld()
    const own = await quiet(() => hier.resolveViewerHierarchy(db, { userId: U_OWN, brokerageId: BA }))
    const brk = await quiet(() => hier.resolveViewerHierarchy(db, { userId: U_BRK1, brokerageId: BA }))
    const noGrant = await quiet(() => hier.resolveViewerHierarchy(db, { userId: U_ADM_NOGRANT, brokerageId: BA }))
    const adminNav = nav.getNavigationForRole("admin")
    const hasLocations = (n: any) => navHrefs(n).includes("/dashboard/admin/locations")
    check("§B POSITIVE CONTROL — the admin menu definition carries Office Locations (so its absence below is the filter, not a missing item)", hasLocations(adminNav))
    const sOwn = navScopeFromHierarchy(own), sBrk = navScopeFromHierarchy(brk), sNo = navScopeFromHierarchy(noGrant)
    const rOwn = scopeNavigation(adminNav, sOwn), rBrk = scopeNavigation(adminNav, sBrk), rNo = scopeNavigation(adminNav, sNo)
    check("§B POSITIVE — the tenant owner (tenant leadership grant, real resolver) keeps Office Locations and reads no notice", sOwn?.kind === "tenant" && hasLocations(rOwn.navigation) && rOwn.notice === null, { sOwn, notice: rOwn.notice })
    check("§B NEGATIVE — an office broker (one office, real resolver) does not see Office Locations — absent, not a dead link", sBrk?.kind === "offices" && sBrk.officeCount === 1 && !hasLocations(rBrk.navigation), sBrk)
    check("§B the narrowed broker is TOLD: the notice says one office and names Settings → Offices", typeof rBrk.notice === "string" && /one office/.test(rBrk.notice) && /Settings → Offices/.test(rBrk.notice), rBrk.notice)
    check("§B the notice names no office (a count only — breadcrumbs/notices never reveal a name)", typeof rBrk.notice === "string" && !/North|South/.test(rBrk.notice))
    check("§B an admin of a multi-office tenant with no recorded grant reads 'own work only' and loses the all-office item", sNo?.kind === "own" && !hasLocations(rNo.navigation) && /own work only/.test(rNo.notice ?? ""), { sNo, notice: rNo.notice })
    const rUnknown = scopeNavigation(adminNav, navScopeFromHierarchy({ ok: false }))
    check("§B FAIL CLOSED — an unreadable scope hides the all-office item and says why", !hasLocations(rUnknown.navigation) && /could not be confirmed/.test(rUnknown.notice ?? ""))
    const rSilent = scopeNavigation(adminNav, { kind: "unknown", narrowed: true, silent: true })
    check("§B still loading / the route failed — the all-office item is hidden and nothing alarming is said", !hasLocations(rSilent.navigation) && rSilent.notice === null)
    const refused = await quiet(() => hier.resolveViewerHierarchy(db, { userId: U_BRK1, brokerageId: BB }))
    check("§B NEGATIVE — a viewer asking for another tenant is refused by the resolver, and the shell turns that into fail-closed", refused?.ok === false && navScopeFromHierarchy(refused)?.kind === "unknown")
  } else check("§B the scope filter and 158A's resolver load", false, { nav: nav.__err, hier: hier.__err })
  // The persona boundaries the menus hold (owner: platform aggregates only; staff never the platform console).
  {
    const sup = navHrefs(NAV.superadmin ?? {})
    check("§B NEGATIVE — platform staff's menu reaches no customer-private surface (/crm, /portal, /dashboard/contacts)", sup.length > 0 && !sup.some((h) => /^\/(crm|portal)(\/|$)|^\/dashboard\/contacts/.test(h)), sup.filter((h) => /^\/(crm|portal)|contacts/.test(h)))
    const staff = ["agent", "broker", "admin", "team_lead", "tc", "isa", "compliance_officer"].filter((r) => NAV[r])
    const leaks = staff.flatMap((r) => navHrefs(NAV[r]).filter((h) => h.startsWith("/dashboard/superadmin")).map((h) => `${r}:${h}`))
    check("§B NEGATIVE — no tenant staff menu links the platform console (/dashboard/superadmin)", staff.length >= 5 && leaks.length === 0, leaks)
    check("§B POSITIVE CONTROL — the platform menu itself does link the platform console", sup.some((h) => h.startsWith("/dashboard/superadmin")))
    const contact = navHrefs(NAV.contact ?? {})
    check("§B customers see their own portal: the contact menu stays inside /portal (or public pages), never /dashboard", contact.length > 0 && !contact.some((h) => h.startsWith("/dashboard")), contact)
  }
  {
    const route = stripped("app/api/dashboard/badge-counts/route.ts")
    const shell = stripped("app/components/layout/app-shell.tsx")
    check("§B the badge route serves nav_scope from the SESSION through 158A's resolver (resolveViewerHierarchy, user.id, no body)", /nav_scope/.test(route) && /resolveViewerHierarchy\(/.test(route) && /userId:\s*user\.id/.test(route) && !/req(uest)?\.json\(\)/.test(route))
    check("§B the shell applies ONE filter to the ONE definition (scopeNavigation(getNavigationForRole(…))) and renders the notice with an Offices link", /scopeNavigation\(\s*getNavigationForRole\(/.test(shell) && /office-scope-notice/.test(shell) && /OFFICE_ACCESS_HREF/.test(shell))
    check("§B no second navigation system: navigation-config remains the only NAVIGATION_BY_ROLE definition", walk("app", (r) => /\.(ts|tsx)$/.test(r)).filter((f) => /\bNAVIGATION_BY_ROLE\s*[:=]/.test(stripComments(raw(f)))).length === 1)
  }

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§C — T57: footer / settings / brand copy resolved per tenant AND office; two tenants and two offices never cross")
  const brand = await load("lib/branding/resolve-brand-context.ts")
  const brandWorld = (): MemClient => memSupabase({
    brokerages: [
      { id: BA, name: "Harbor Realty", logo_url: null, primary_color: "#111111", website: "https://harbor.example", phone: "555-0100", license_number: "HR-0001", license_state: "ny" },
      { id: BB, name: "Bayside Realty", logo_url: null, primary_color: "#222222", website: "https://bayside.example", phone: "555-0200", license_number: "BY-9999", license_state: "fl" },
    ],
    global_settings: [], brokerage_brand_settings: [], brand_voice_profile: [],
    locations: [
      { id: L1, brokerage_id: BA, name: "North", legal_name: "Harbor North LLC", dba: "Harbor North", license_number: "NORTH-111", license_state: "ny", brand_overrides: { primary_color: "#0a5f38", tagline: "North shore homes" }, status: "active" },
      { id: L2, brokerage_id: BA, name: "South", legal_name: "Harbor South LLC", dba: "Harbor South", license_number: "SOUTH-222", license_state: "ny", brand_overrides: {}, status: "active" },
      { id: LB, brokerage_id: BB, name: "Bay HQ", legal_name: "Bayside HQ Inc", dba: "Bayside HQ", license_number: "BAY-333", license_state: "fl", brand_overrides: { tagline: "Bayside since 1990" }, status: "active" },
      { id: L_OFF, brokerage_id: BA, name: "Closed", legal_name: "Harbor Closed LLC", dba: "Harbor Closed", license_number: "CLOSED-444", license_state: "ny", brand_overrides: {}, status: "inactive" },
    ],
    teams: [{ id: TB, brokerage_id: BB, name: "Bay Team", logo_url: "https://bay.example/logo.png", primary_color: "#ff0000", accent_color: null, website: null, phone: null, tagline: "Bay Team rules" }],
    agents: [
      { id: AG1, user_id: U_AG1, brokerage_id: BA, location_id: L1, phone_office: null, phone_mobile: null, photo_url: null, license_number: null, license_state: null },
      { id: AG2, user_id: U_AG2, brokerage_id: BA, location_id: L2, phone_office: null, phone_mobile: null, photo_url: null, license_number: null, license_state: null },
      { id: AGB, user_id: U_AGB, brokerage_id: BB, location_id: LB, phone_office: "555-0333", phone_mobile: null, photo_url: null, license_number: "AGB-777", license_state: "fl" },
    ],
  })
  if (typeof brand.resolveBrandContext === "function") {
    G.__W158K.db = brandWorld()
    const rb = (a: any) => quiet(() => brand.resolveBrandContext(a))
    const north = await rb({ brokerageId: BA, agentUserId: U_AG1 })
    const south = await rb({ brokerageId: BA, agentUserId: U_AG2 })
    const flat = (x: any) => JSON.stringify(x ?? {})
    check("T57 POSITIVE — an agent of the North office prints the North office's name and License #", north?.displayName === "Harbor North" && north?.display?.licenseLine === "NY License # NORTH-111" && north?.source?.license === "office", { displayName: north?.displayName, license: north?.display?.licenseLine, src: north?.source })
    check("T57 POSITIVE — an agent of the South office prints the South office's name and License #", south?.displayName === "Harbor South" && south?.display?.licenseLine === "NY License # SOUTH-222", { displayName: south?.displayName, license: south?.display?.licenseLine })
    check("T57 the office's own colour and tagline reach its pieces (brand_overrides), and Fair Housing still names the tenant of record", north?.visual?.primaryColor === "#0a5f38" && north?.display?.tagline === "North shore homes" && /Harbor Realty/.test(north?.fairHousing?.longDisclosure ?? ""), { color: north?.visual?.primaryColor, tagline: north?.display?.tagline })
    check("T57 NEGATIVE — the North piece carries nothing of the South office or of the other tenant", !/Harbor South|SOUTH-222|Bayside|BAY-333|BY-9999|AGB-777/.test(flat(north)), flat(north).match(/Harbor South|SOUTH-222|Bayside|BAY-333|BY-9999|AGB-777/g))
    check("T57 NEGATIVE — the South piece carries nothing of the North office", !/Harbor North|NORTH-111|North shore/.test(flat(south)))
    const xTeam = await rb({ brokerageId: BA, teamId: TB })
    check("T57 NEGATIVE — another tenant's TEAM id never brands this tenant's piece (team read pinned to the tenant)", xTeam?.teamName == null && xTeam?.displayName === "Harbor Realty" && !/Bay Team|bay\.example|#ff0000/.test(flat(xTeam)), { teamName: xTeam?.teamName, displayName: xTeam?.displayName, logo: xTeam?.visual?.logoUrl })
    const xAgent = await rb({ brokerageId: BA, agentUserId: U_AGB })
    check("T57 NEGATIVE — another tenant's AGENT never signs this tenant's piece (no License #, phone or office of theirs)", !/AGB-777|555-0333|Bayside HQ|BAY-333/.test(flat(xAgent)) && xAgent?.display?.licenseLine === "NY License # HR-0001", { license: xAgent?.display?.licenseLine, phone: xAgent?.display?.phone })
    const xOffice = await rb({ brokerageId: BA, locationId: LB })
    check("T57 NEGATIVE — another tenant's OFFICE id is never used (office read pinned to the tenant)", xOffice?.officeId == null && !/Bayside|BAY-333/.test(flat(xOffice)) && xOffice?.display?.licenseLine === "NY License # HR-0001", { officeId: xOffice?.officeId, license: xOffice?.display?.licenseLine })
    const ownOffice = await rb({ brokerageId: BB, locationId: LB })
    check("T57 POSITIVE CONTROL — the same office id under ITS OWN tenant does brand the piece (the negative above is the pin, not a broken read)", ownOffice?.displayName === "Bayside HQ" && ownOffice?.display?.licenseLine === "FL License # BAY-333", { displayName: ownOffice?.displayName, license: ownOffice?.display?.licenseLine })
    const ownTeam = await rb({ brokerageId: BB, teamId: TB })
    check("T57 POSITIVE CONTROL — the team under its own tenant does brand the piece", ownTeam?.teamName === "Bay Team" && ownTeam?.displayName === "Bay Team")
    const closed = await rb({ brokerageId: BA, locationId: L_OFF })
    check("T57 an inactive office does not brand anything (falls through to the tenant)", closed?.officeId == null && closed?.displayName === "Harbor Realty" && !/CLOSED-444/.test(flat(closed)))
    const tenantOnly = await rb({ brokerageId: BA })
    check("T57 tenant-wide piece (no agent, no office) prints the tenant's own License #", tenantOnly?.displayName === "Harbor Realty" && tenantOnly?.display?.licenseLine === "NY License # HR-0001" && tenantOnly?.source?.license === "brokerage")
    const agentLic = await rb({ brokerageId: BB, agentUserId: U_AGB })
    check("T57 the responsible licensee still wins: an agent with a License # signs with their own, under their office's name", agentLic?.display?.licenseLine === "FL License # AGB-777" && agentLic?.displayName === "Bayside HQ")
    G.__W158K.db = memSupabase({ brokerages: [{ id: BA, name: "Harbor Realty", license_number: "HR-0001", license_state: "ny" }], agents: [{ id: AG1, user_id: U_AG1, brokerage_id: BA, location_id: L1 }], global_settings: [], brokerage_brand_settings: [], teams: [], brand_voice_profile: [], locations: [] }, { refuse: { locations: "permission denied for table locations" } })
    const refusedOffice = await rb({ brokerageId: BA, agentUserId: U_AG1 })
    check("T57 a REFUSED office read is said (readErrors), and the piece falls through to the tenant — never another office", (refusedOffice?.readErrors ?? []).some((e: string) => /^locations:/.test(e)) && refusedOffice?.displayName === "Harbor Realty", refusedOffice?.readErrors)
  } else check("T57 resolveBrandContext loads", false, brand.__err)
  {
    const portal = stripped("app/portal/[contactId]/layout.tsx")
    check("T57 the customer portal chrome is branded by the client's own agent (agentUserId passed → that agent's office), tenant from the contact row", /resolveBrandContext\(\{[^}]*agentUserId:/.test(portal))
    const cascade = stripped("lib/branding/resolve-brand-context.ts")
    const pinned = ["teams", "agents", "locations", "brand_voice_profile"].filter((t) => new RegExp(`from\\("${t}"\\)[\\s\\S]{0,400}?\\.eq\\("brokerage_id",\\s*args\\.brokerageId\\)`).test(cascade))
    check("T57 every tier read in the one cascade is pinned to the tenant (teams, agents, locations, brand_voice_profile)", pinned.length === 4, pinned)
    check("T57 the License line is spelled 'License #' at every tier (agent, office, brokerage)", (cascade.match(/License # \$\{/g) ?? []).length >= 3)
  }

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§D — the design tokens, measured: contrast (light + dark), 44 px touch, 8-pt rows, type scale; no hard-coded token values")
  const css = raw("app/globals.css")
  const block = (sel: string): Map<string, string> => {
    const m = new Map<string, string>()
    const re = new RegExp(`(^|\\n)${sel.replace(".", "\\.")}\\s*\\{([^}]*)\\}`)
    const b = re.exec(css)?.[2] ?? ""
    for (const d of b.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) m.set(d[1], d[2].trim())
    return m
  }
  const hslToRgb = (v: string): [number, number, number] | null => {
    const m = /^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/.exec(v.trim())
    if (!m) return null
    const h = Number(m[1]) / 360, s = Number(m[2]) / 100, l = Number(m[3]) / 100
    if (s === 0) return [l, l, l]
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q
    const f = (t: number) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p }
    return [f(h + 1 / 3), f(h), f(h - 1 / 3)]
  }
  const lum = ([r, g, b]: [number, number, number]) => { const c = (x: number) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b) }
  const ratio = (a: [number, number, number], b: [number, number, number]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
  check("§D POSITIVE CONTROL — the contrast arithmetic gives 21:1 for black on white and 1:1 for white on white", Math.abs(ratio([0, 0, 0], [1, 1, 1]) - 21) < 0.01 && Math.abs(ratio([1, 1, 1], [1, 1, 1]) - 1) < 1e-9)
  const STATES = ["success", "warning", "info", "held", "unknown"]
  for (const sel of [":root", ".dark"]) {
    const t = block(sel)
    const bad: string[] = [], measured: string[] = []
    let n = 0
    for (const s of STATES) {
      const fg = t.get(s), fill = t.get(s), on = t.get(`${s}-foreground`)
      for (const surface of ["background", "card", "muted"]) {
        const sv = t.get(surface)
        const a = fg ? hslToRgb(fg) : null, b = sv ? hslToRgb(sv) : null
        if (!a || !b) { bad.push(`${s} on ${surface}: unreadable`); continue }
        const r = ratio(a, b); n++; measured.push(`${s}/${surface} ${r.toFixed(2)}`)
        if (r < 4.5) bad.push(`text-${s} on ${surface} ${r.toFixed(2)}`)
      }
      const a = on ? hslToRgb(on) : null, b = fill ? hslToRgb(fill) : null
      if (!a || !b) { bad.push(`${s}-foreground on ${s}: unreadable`); continue }
      const r = ratio(a, b); n++; measured.push(`${s}-fg/${s} ${r.toFixed(2)}`)
      if (r < 4.5) bad.push(`${s}-foreground on bg-${s} ${r.toFixed(2)}`)
    }
    console.log(`  · ${sel}: ${measured.join(", ")}`)
    check(`§D every state-token pair in ${sel} (5 states × page/card/muted text + label on fill = ${STATES.length * 4}) meets 4.5:1, MEASURED`, n === STATES.length * 4 && bad.length === 0, bad)
  }
  {
    const root = block(":root")
    const touch = Number(/^(\d+)px$/.exec(root.get("touch-target") ?? "")?.[1] ?? NaN)
    check("§D the touch-target token is at least 44 px (WCAG 2.5.5 / 2.5.8) and Tailwind exposes it (min-h-touch)", touch >= 44 && /--spacing-touch:\s*var\(--touch-target\)/.test(css), root.get("touch-target"))
    const rows = [...css.matchAll(/--row-height:\s*(\d+)px/g)].map((m) => Number(m[1]))
    check("§D every row-height (comfortable and compact density) is on the 8-pt grid", rows.length >= 2 && rows.every((r) => r % 8 === 0), rows)
    const fine = /@media\s*\(pointer:\s*fine\)\s*\{\s*\[data-density="compact"\]\s*\{\s*--row-height:\s*(\d+)px/.exec(css)
    check("§D compact density shrinks rows ONLY for a fine pointer (a touch screen never goes below the touch target)", !!fine && /\[data-density="compact"\]\s*\{\s*--row-height:\s*(\d+)px/.exec(css)?.[1] !== undefined && Number(/\[data-density="compact"\]\s*\{\s*--row-height:\s*(\d+)px/.exec(css)![1]) >= touch)
    const scale = ["caption", "body", "title", "heading", "display"].map((k) => Number(new RegExp(`--text-${k}:\\s*([\\d.]+)rem`).exec(css)?.[1] ?? NaN))
    check("§D the type scale is five named steps, strictly increasing, body = 1rem", scale.every((x) => !Number.isNaN(x)) && scale.every((x, i) => i === 0 || x > scale[i - 1]) && scale[1] === 1, scale)
  }
  {
    const tsx = walk("app", (r) => /\.tsx$/.test(r)).concat(walk("components", (r) => /\.tsx$/.test(r)))
    const PX44 = /\b(min-)?[hw]-\[44px\]/g
    const HEX = /\b(?:bg|text|border|from|to|via|ring|fill|stroke)-\[#[0-9a-fA-F]{3,8}\]/g
    const HEX_ALLOW: Record<string, string> = { "app/dashboard/calendar/components/os/calendar-sync-status-card.tsx": "Microsoft's brand mark colour (#0078D4) on the Outlook connect button — a third-party brand, not a theme value" }
    const find = (src: string, re: RegExp) => [...stripComments(src).matchAll(re)].length
    let px = 0, hex = 0
    const pxFiles: string[] = [], hexFiles: string[] = []
    for (const f of tsx) {
      const s = raw(f)
      const a = find(s, PX44); if (a) { px += a; pxFiles.push(`${f} (${a})`) }
      if (HEX_ALLOW[f]) continue
      const b = find(s, HEX); if (b) { hex += b; hexFiles.push(`${f} (${b})`) }
    }
    console.log(`  · scanned ${tsx.length} .tsx files under app/ and components/ (comments stripped)`)
    check("§D no page hard-codes the touch target (`min-h-[44px]` / `min-w-[44px]`) — it uses min-h-touch / min-w-touch", px === 0, pxFiles.slice(0, 20))
    check("§D no page hard-codes an arbitrary hex colour class (the one allowlisted third-party brand mark aside)", hex === 0, hexFiles.slice(0, 20))
    check("§D POSITIVE CONTROL — the finders recognise `min-h-[44px]` and `bg-[#1e3a5f]` in live code, and ignore them in a comment", find('<a className="min-h-[44px] bg-[#1e3a5f]" />', PX44) === 1 && find('<a className="bg-[#1e3a5f]" />', HEX) === 1 && find("// was min-h-[44px] bg-[#1e3a5f]\nconst x = 1", PX44) + find("// was bg-[#1e3a5f]\nconst x = 1", HEX) === 0)
    const touchUsers = tsx.filter((f) => /\bmin-[hw]-touch\b/.test(stripComments(raw(f)))).length
    console.log(`  · files using the touch token: ${touchUsers}`)
  }

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§E — the five shared states (empty / loading / error / held / unknown), rendered")
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__W158K.React = React
  const rgn = await load("app/components/shared/role-gate-notice.tsx")
  if (typeof rgn.SurfaceState === "function") {
    const html = (p: any) => renderToStaticMarkup(React.createElement(rgn.SurfaceState, p))
    const kinds = ["empty", "error", "held", "unknown"]
    const out = Object.fromEntries(kinds.map((k) => [k, html({ kind: k, title: `T ${k}`, next: { label: `Do ${k}`, href: `/next/${k}` } })]))
    check("§E every non-loading state renders its title AND a real next-action link at least 44 px tall", kinds.every((k) => out[k].includes(`T ${k}`) && out[k].includes(`href="/next/${k}"`) && /min-h-touch/.test(out[k])), out)
    check("§E held and unknown are their own states, drawn with their own tokens — never the error or empty look", /data-surface-state="held"/.test(out.held) && /text-held/.test(out.held) && /data-surface-state="unknown"/.test(out.unknown) && /text-unknown/.test(out.unknown) && !/text-destructive/.test(out.held + out.unknown))
    check("§E error is announced (role=alert); the others are a polite status", /role="alert"/.test(out.error) && /role="status"/.test(out.held) && /role="status"/.test(out.empty))
    const loading = html({ kind: "loading" })
    check("§E loading is busy (aria-busy) and has no dead action", /aria-busy="true"/.test(loading) && !/<a /.test(loading))
    check("§E POSITIVE CONTROL — the renderer shows a link only when one is given (the empty-state link above is the component's, not the harness's)", !/<a /.test(html({ kind: "loading", title: "x" })))
    const ops = stripped("app/dashboard/operations/operations-client.tsx")
    check("§E the operations page's private EmptyState is gone and its three empty states use the shared one with a next action", !/function EmptyState\(/.test(ops) && (ops.match(/<SurfaceState\b[^>]*kind="empty"/g) ?? []).length >= 3)
  } else check("§E SurfaceState exists in the shared notice module", false, rgn.__err)

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§F — the dashboard leads with the five outcome questions (today · AI can do · your judgment · stuck · value)")
  const focus = await load("app/components/shell/todays-focus-card.tsx")
  if (typeof focus.sortBriefIntoOutcomes === "function" && typeof focus.TodaysFocusCard === "function") {
    const brief = {
      userId: "u", userType: "broker", brokerageId: BA, briefingDate: "2026-01-02", summary: "Two things need you.", generatedAt: "2026-01-02T00:00:00Z",
      priorities: [
        { id: "pending-approvals", title: "3 approvals waiting", body: "b", severity: "high", ctas: [{ label: "Review", href: "/dashboard/admin/command-center" }] },
        { id: "stuck-deal-1", title: "12 Oak St stalled", body: "b", severity: "medium" },
        { id: "draft-1", title: "Draft follow-ups", body: "b", severity: "low", manager: "campaign_orchestrator" },
        { id: "call-1", title: "Call Bea", body: "b", severity: "low" },
      ],
      metrics: [{ label: "Active agents", value: 12 }, { label: "Contribution margin YTD (ledger)", value: "$41,000", lens: "value" }],
    }
    const sorted = focus.sortBriefIntoOutcomes(brief)
    const lensOf = (l: string) => sorted.find((s: any) => s.lens === l)
    check("§F the five questions come in the directive's order", sorted.map((s: any) => s.lens).join(",") === "today,ai_can_do,needs_judgment,stuck,value", sorted.map((s: any) => s.lens))
    check("§F each item lands under the question it answers (judgment / stuck / AI-owned / today / measured value)", lensOf("needs_judgment")?.priorities[0]?.id === "pending-approvals" && lensOf("stuck")?.priorities[0]?.id === "stuck-deal-1" && lensOf("ai_can_do")?.priorities[0]?.id === "draft-1" && lensOf("today")?.priorities[0]?.id === "call-1" && lensOf("value")?.metrics[0]?.value === "$41,000")
    check("§F nothing is invented: every priority appears exactly once", sorted.reduce((n: number, s: any) => n + s.priorities.length, 0) === brief.priorities.length)
    const html = renderToStaticMarkup(React.createElement(focus.TodaysFocusCard, { brief }))
    const order = [...html.matchAll(/data-outcome-lens="([a-z_]+)"/g)].map((m) => m[1])
    check("§F the rendered card leads with the five questions as labelled sections, in order", order.join(",") === "today,ai_can_do,needs_judgment,stuck,value" && /What value it generated/.test(html), order)
    const empty = renderToStaticMarkup(React.createElement(focus.TodaysFocusCard, { brief: { ...brief, priorities: [{ id: "call-1", title: "Call Bea", body: "b", severity: "low" }], metrics: [] } }))
    // PIN MOVED (wave 159 round QZ pass 8, lane VF): the empty sentences got shorter ("No measured value is in today's brief." →
    // "No measured value today.") and an empty question is one row. Same rule: a question with nothing SAYS so in words.
    check("§F a question with nothing in the brief SAYS so in words (no blank section)", /No measured value today\./.test(empty) && /Nothing is waiting on your decision/.test(empty))
    check("§F the priority's next action is a real link at least 44 px tall", /href="\/dashboard\/admin\/command-center"/.test(html) && /min-h-touch/.test(html))
    const broker = stripped("lib/intelligence/user-type-briefs/broker.ts")
    check("§F the broker brief marks its one measured outcome (ledger contribution margin) as value", /lens:\s*"value",\s*label:\s*"Contribution margin YTD \(ledger\)"/.test(broker))
  } else check("§F the focus card exports the outcome sorter", false, focus.__err)

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§G — the copy lexicon over user-facing strings (stripped source; fixtures excluded)")
  const CUSTOMER = /^app\/(portal|\(external-portal\)|p|v|site|home-value|open-house|qr|lm|embed|widget|listing|reviews|get-started|pricing|privacy|legal|search|unsubscribe|trust|team|referral-partners)\/|^app\/components\/portal\//
  const FIXTURE = /(^|\/)(__tests__|__fixtures__|fixtures?|seed|demo-data|mocks?)(\/|$)|\.(test|spec|fixture)\.tsx?$/
  const fragments = (src: string): string[] => {
    const s = stripComments(src)
    const out = stringLiterals(s).map((l: any) => String(l.text))
    for (const m of blankStrings(s).matchAll(/>([^<>{}]*[A-Za-z][^<>{}]*)</g)) { const t = m[1]; if (!/[=;()]|=>|&&|\|\|/.test(t)) out.push(t) }
    return out
  }
  const prose = (t: string) => /[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(t)
  const RULES: Record<string, { re: RegExp; scope: (f: string) => boolean; extra?: RegExp; why: string }> = {
    licence: { re: /\blicenc(?:e|es|ed|ing)\b/i, scope: () => true, why: "say License (US spelling) wherever a person reads it" },
    guaranteed_sale: { re: /\bguarantee[ds]?\s+(?:sale|to\s+sell|sold|offer)\b|\bsale\s+guarantee\b|\bguaranteed\s+(?:buyer|close)\b/i, scope: () => true, why: "never 'guaranteed sale' without a verified authorized offer" },
    ai_no_effort: { re: /\b(?:no|zero|without(?:\s+any)?)\s+effort\b|\beffortless(?:ly)?\b|\bno\s+work\s+(?:required|needed)\b/i, extra: /\b(?:AI|A\.I\.|automat\w*|autopilot|generated)\b/i, scope: () => true, why: "never 'AI generated with no effort' claims" },
    consumer_jargon: { re: /\b(?:cadence|drip|nurtur\w*)\b/i, scope: (f) => CUSTOMER.test(f), why: "no 'cadence' / 'drip' / 'nurture' on consumer surfaces" },
  }
  const KNOWN: Record<string, Record<string, string>> = { licence: { "lib/kernel/manager-registry.ts": "integrator-owned file (hard limit) — reported to the integrator, not edited" } }
  const scan = (f: string, src: string) => {
    const hits: Array<{ rule: string; text: string }> = []
    for (const t of fragments(src)) {
      if (!prose(t)) continue
      for (const [k, r] of Object.entries(RULES)) if (r.scope(f) && r.re.test(t) && (!r.extra || r.extra.test(t))) hits.push({ rule: k, text: t.replace(/\s+/g, " ").slice(0, 140) })
    }
    return hits
  }
  // positive controls first: the scanner must still recognise every defect it was written for
  const SPEC = [
    'export const a = "Upload your licence before you list."',
    "export const B = () => <p>We offer a guaranteed sale on every home.</p>",
    'export const c = "AI generated listings with zero effort from you."',
    "export const D = () => <span>Join our drip and nurture cadence today.</span>",
  ].join("\n")
  const specHits = scan("app/portal/x/specimen.tsx", SPEC).map((h) => h.rule).sort().join(",")
  check("§G POSITIVE CONTROL — the scanner finds all four defects in a specimen (string literal and JSX text)", specHits === "ai_no_effort,consumer_jargon,guaranteed_sale,licence", specHits)
  const COMMENTED = '// Upload your licence — a guaranteed sale, AI with zero effort, drip cadence\n/* licence */\nexport const ok = "Upload your License before you list."'
  check("§G POSITIVE CONTROL — a defect inside a COMMENT is not counted (a tombstone is not copy)", scan("app/portal/x/specimen.tsx", COMMENTED).length === 0, scan("app/portal/x/specimen.tsx", COMMENTED))
  check("§G POSITIVE CONTROL — jargon is a consumer-surface rule: the same words on a staff page are allowed", scan("app/dashboard/x/specimen.tsx", "export const D = () => <span>Edit the drip cadence for this campaign.</span>").length === 0)
  check("§G POSITIVE CONTROL — 'effortless' with no AI/automation claim (a seller's own phrase) is not an AI-effort claim", scan("app/settings/x.tsx", 'export const p = "Our homes feel effortless to live in."').length === 0)
  const files = walk("app", (r) => /\.tsx?$/.test(r) && !r.endsWith(".d.ts")).concat(walk("lib", (r) => /\.tsx?$/.test(r) && !r.endsWith(".d.ts"))).filter((f) => !FIXTURE.test(f))
  const all: Record<string, string[]> = { licence: [], guaranteed_sale: [], ai_no_effort: [], consumer_jargon: [] }
  const known: string[] = []
  let frags = 0
  for (const f of files) {
    const src = raw(f)
    frags += fragments(src).length
    for (const h of scan(f, src)) { if (KNOWN[h.rule]?.[f]) known.push(`${h.rule} ${f}: ${h.text}`); else all[h.rule].push(`${f}: ${h.text}`) }
  }
  console.log(`  · denominator: ${files.length} files (app/ + lib/, fixtures excluded), ${frags} string/JSX-text fragments; customer-surface files: ${files.filter((f) => CUSTOMER.test(f)).length}`)
  console.log(`  · known and reported, not counted: ${known.length}${known.length ? " — " + known.slice(0, 6).join(" | ") : ""}`)
  for (const [k, v] of Object.entries(all)) check(`§G ${k}: 0 in user-facing copy — ${RULES[k].why}`, v.length === 0, v.slice(0, 12))
  console.log("  · NOT READ by this scanner: text assembled at run time from data (template fields, DB copy, model output), strings in .json/.md/.html, e-mail bodies stored in the database, and PDF text drawn by a renderer from data.")

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§H — deal mobility: the departing agent reads their own cases; an admin reads the tenant's; nobody else reads any")
  const act = await load("app/actions/brokerage-transfer.ts")
  if (typeof act.listDealMobilityCasesAction === "function") {
    const mk = () => memSupabase({
      deal_mobility_cases: [
        { id: id("5", 1), source_brokerage_id: BA, target_brokerage_id: BB, subject_user_id: U_AG1, status: "awaiting_former", decision: "pending", source_transaction_id: id("e", 1), target_transaction_id: null, reasons: ["former brokerage has not attested"], created_at: "2026-01-01T00:00:00Z" },
        { id: id("5", 2), source_brokerage_id: BA, target_brokerage_id: BB, subject_user_id: U_AG2, status: "awaiting_former", decision: "pending", source_transaction_id: id("e", 2), target_transaction_id: null, reasons: [], created_at: "2026-01-01T00:00:00Z" },
      ],
      user_role_assignments: [],
      // Wave 159 (lane A2): a roster seat now reads the cases inside its oversight (the ONE list scope,
      // lib/auth/agent-work-oversight.ts resolveAgentWorkListScope), which first confirms the viewer's own seat row in this
      // tenant — so the owner's seat is on the fixture (a single-office tenant: the owner's scope is the whole tenant).
      users: [{ id: U_OWN, brokerage_id: BA, user_type: "broker_owner", location_id: null, team_id: null }],
    })
    const as = async (userId: string, userType: string) => { const db = mk(); G.__W158K.db = db; G.__W158K.caller = { ok: true, supabase: db, userId, userType, brokerageId: BA }; return quiet(() => act.listDealMobilityCasesAction()) }
    const agent1 = await as(U_AG1, "agent")
    check("§H POSITIVE — the departing agent reads their OWN case", agent1?.ok === true && agent1.cases.length === 1 && agent1.cases[0].id === id("5", 1), agent1)
    const tc = await as(U_TC, "tc")
    check("§H NEGATIVE — another seat of the tenant (a TC with no case) reads none of the cases or their reasons", tc?.ok === true && tc.cases.length === 0, tc)
    const owner = await as(U_OWN, "broker_owner")
    check("§H POSITIVE CONTROL — a tenant admin reads the tenant's cases (so the negative above is the filter, not an empty table)", owner?.ok === true && owner.cases.length === 2, owner)
    G.__W158K.db = memSupabase({ deal_mobility_cases: [], user_role_assignments: [] }, { refuse: { user_role_assignments: "permission denied" } })
    G.__W158K.caller = { ok: true, supabase: G.__W158K.db, userId: U_TC, userType: "tc", brokerageId: BA }
    const refusedGrant = await quiet(() => act.listDealMobilityCasesAction())
    check("§H FAIL CLOSED — a refused permission read refuses the list, in words", refusedGrant?.ok === false && /permissions/.test(refusedGrant.error ?? ""), refusedGrant)
  } else check("§H the mobility list action loads", false, act.__err)
  {
    const card = stripped("app/settings/users/brokerage-adoption-card.tsx")
    const page = stripped("app/settings/users/page.tsx")
    // Pin updated (wave 159 round QZ, lane TD): the card is now handed its pickers' data by the page (<DealMobilityCard
    // choices={…} />, read through listDealMobilityChoicesAction) — it no longer asks for typed ids. Same rule: the UI is mounted on
    // the existing settings page, no new page, and uses 158A's four actions.
    check("§H the deal-mobility UI sits on the EXISTING brokerage-transfer settings page (no new page) and uses 158A's four actions", /export function DealMobilityCard\(/.test(card) && /<DealMobilityCard\b[^>]*\/>/.test(page) && ["listDealMobilityCasesAction", "openDealMobilityCaseAction", "attestDealMobilityAction", "recordDealMobilityClientAuthorizationAction"].every((a) => card.includes(a)) && !existsSync(join(ROOT, "app/settings/deal-mobility")))
  }

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE158_K_PASS" : "WAVE158_K_FAIL")
  if (failed) console.log("FAILED:\n  - " + fails.join("\n  - "))
  console.log(`
BLIND SPOTS
  · §A areas are classified by route path, not by what a page renders; a page whose path misleads is misfiled. Roles are
    counted from the menu definition only — a page reached by a link inside another page (not a menu) reads as "not primary".
  · §B drives the real resolver over an in-memory database; the live organization_members grants are not read here. Only
    'locations' is marked tenant-wide in the menu: other admin pages that list every office decide that inside their own
    gates (they are not dead links today — they render the scoped view), so they are not hidden.
  · §C proves the cascade; the 20 callers of resolveBrandContext are checked only for the portal layout's agentUserId. PDFs and
    e-mails that build their own License line (section-render, lead-magnets, consultation-render — lane 158H) bypass it.
  · §D measures the five state tokens' pairs; the pre-existing token pairs are measured by test:ui-palette-contrast. The
    hard-code finders cover the touch target and arbitrary hex colour classes, not every value a token could provide
    (inline style={{…}} colours and arbitrary px spacing are not scanned).
  · §G reads string literals and JSX text in app/ and lib/ only (see NOT READ above). "Every surface answers the reader's
    question first" is enforced by the SurfaceState type (title + next action) and the focus card's five questions, not by
    reading every page.
  · T55's rendered half (narrow viewport, keyboard-only) is not in this guard — see scripts/wave158-k-journeys.ts and its
    screenshots; anything not run against a running app is labelled NOT RUN there.`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE158_K_FAIL`); process.exit(1) })
