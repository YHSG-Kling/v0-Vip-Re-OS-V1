/**
 * WAVE 159 · LANE 159K1 — the shared responsive shell, the navigation regrouped into the SEVEN journeys over the one
 * NAVIGATION_BY_ROLE, and the Command Center that answers "what matters to me right now" in four role shapes.
 *
 * Brief 159K1 (verbatim excerpt): "Guard `scripts/wave159-k1-guard.ts` (nav journeys complete per role, no manager key or
 * snake_case rendered, scope filter fails closed) with red at base."
 *
 * DRIVES THE REAL MODULES, loaded from W159K1_ROOT (default: the working tree), so the same file run against the wave's base
 * tree shows which cases were red before the lane:
 *   §A app/config/navigation-config.ts groupNavigationByJourney / navSectionOf / NAV_JOURNEYS over EVERY role of
 *      NAVIGATION_BY_ROLE (and the staff unions getNavigationForRole builds): lossless, nothing unclassified, the platform
 *      journey only for platform staff, external personas flat — each finder with a positive control
 *   §B breadcrumbsFor / shellPageContext / navScopeChip — the shell's context comes only from the person's OWN menu; an unknown
 *      scope never reads as the whole brokerage; an unknown decision count is never a guessed zero
 *   §C app/components/layout/sidebar.tsx Sidebar, rendered (react-dom/server): the journey headings, every menu link once
 *   §D app/dashboard/admin/command-center/exceptions-first-panel.tsx ExceptionsFirstPanel and
 *      app/components/shell/todays-focus-card.tsx TodaysFocusCard, rendered with kernel strings that CARRY stored keys and
 *      code names: the visible text holds no snake_case key, no manager key and no code token; the assigned manager is the
 *      registry's English name; a view that could not be built is said, never "nothing needs you"
 *   §E commandCenterScopeOptions over the REAL 159A0 resolver (lib/auth/agent-work-oversight.ts resolveAgentWorkListScope)
 *      on an in-memory two-office tenant: the owner keeps every office, an office broker never sees the other office, its
 *      team or its agents, a refused scope offers nothing but the default view — and commandCenterRoleShape's four shapes
 *   §F the page wiring (stripped source): the list scope is the SESSION viewer's, cuts the options BEFORE a ?view= is
 *      validated, and a refusal holds the switcher
 *   §G app/components/layout/plain-label.ts — the shell's one display vocabulary
 *   §H app/globals.css — the pairs this lane added, MEASURED light and dark (navy sidebar, canvas, soft state pills)
 *
 * Every negative has a positive control beside it. Nothing is written inside the repository; no fixture is judged against
 * the real clock (every render is handed its own `now`).
 *
 * Run:         NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-k1-guard.ts
 * Red at base: W159K1_ROOT=<base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-k1-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159K1_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => blankStrings(stripComments(raw(f)))
const quiet = async <T,>(f: () => Promise<T> | T): Promise<T | { __threw: string }> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}

// ── THE SEAMS (installed BEFORE any product module loads; data: modules read state from globalThis.__W159K1) ───────────────
const G = globalThis as any
G.__W159K1 = { mem: null as MemClient | null, refuse: null as string | null, React: null as any, pathname: "/dashboard" }
/** The service client: the in-memory database, or the same client with ONE table refused (a refused read — CLAUDE.md §3). */
G.__W159K1.db = () => {
  const m = G.__W159K1.mem as MemClient
  const table = G.__W159K1.refuse as string | null
  if (!table) return m
  const refusal = { data: null, error: { message: "permission denied (fixture)", code: "42501" } }
  const chain: any = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? (res: (v: unknown) => unknown) => res(refusal) : k === "maybeSingle" || k === "single" ? async () => refusal : () => chain), apply: () => chain })
  return new Proxy(m as any, { get: (t, k) => (k === "from" ? (tb: string) => (tb === table ? chain : t.from(tb)) : t[k]) })
}
const S = "globalThis.__W159K1"
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db() }`,
  // teams.team_lead_id → the led team; agents.team_id → the agent's team (the real one asks a database function).
  "@/lib/teams/team-scope": `export async function leadsAgentsTeam(svc, userId, agentId){ const t = ${S}.mem.tables; const led = (t.teams ?? []).find((x) => x.team_lead_id === userId && !x.deleted_at) ?? null; if (!led) return { ok: true, leads: false, ledTeamId: null }; const a = (t.agents ?? []).find((x) => x.id === agentId); return { ok: true, leads: !!a && a.team_id === led.id, ledTeamId: led.id } }`,
  // next/link renders a plain anchor (the props it is handed, href flattened) — the markup a test can read.
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : (href && href.pathname) || '' }, children) }`,
  "next/navigation": `export const usePathname = () => ${S}.pathname; export const useRouter = () => ({ push(){}, replace(){}, refresh(){}, back(){}, prefetch(){} }); export const useSearchParams = () => new URLSearchParams(); export const redirect = () => { throw new Error('redirect') }; export const notFound = () => { throw new Error('notFound') }`,
  "@/app/actions/brief-audio": "export const generateBriefAudio = async () => ({ success: false, error: 'stub' })",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    if (spec.startsWith("@/components/")) { const a = aliasPath(`components/${spec.slice("@/components/".length)}`) ?? aliasPath(`app/components/${spec.slice("@/components/".length)}`); if (a) return next(pathToFileURL(a).href, ctx) }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? next(pathToFileURL(a).href, ctx) : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `absent: ${p}` }; try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String(e) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)

// ── THE LEAK FINDER (one definition; every rendered-copy check uses it, and it has its own positive controls) ──────────────
const SNAKE = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g
const CAMEL = /\b[a-z]+[A-Z][A-Za-z0-9]*\b/g
const CALL = /\b\w+\.\w+\(/g
const decode = (s: string) => s.replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
/** What a person reads or hears: the text between tags, plus aria-label / title / alt / placeholder values. */
function visibleText(html: string): string {
  const attrs = [...html.matchAll(/\s(?:aria-label|title|alt|placeholder)="([^"]*)"/g)].map((m) => m[1])
  const body = html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ")
  return decode(`${body} ${attrs.join(" ")}`).replace(/\s+/g, " ").trim()
}
function leaks(text: string, managerKeys: readonly string[]): string[] {
  const out = new Set<string>()
  for (const m of text.matchAll(SNAKE)) out.add(m[0])
  for (const m of text.matchAll(CAMEL)) out.add(m[0])
  for (const m of text.matchAll(CALL)) out.add(m[0])
  for (const k of managerKeys) if (new RegExp(`\\b${k}\\b`).test(text)) out.add(k)
  return [...out]
}

// ── THE WORLD for §E: one tenant, two offices, two teams (fixed uuid-shaped ids) ───────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), LA1 = id("2", 1), LA2 = id("2", 2), TA1 = id("3", 1), TA2 = id("3", 2)
const U_OWN = id("a", 1), U_BRK1 = id("a", 2), U_LEAD1 = id("a", 3), U_LEAD2 = id("a", 4), U_AG1 = id("a", 5), U_AG2 = id("a", 6), U_AG3 = id("a", 7)
const AG_L1 = id("c", 1), AG_L2 = id("c", 2), AG1 = id("c", 3), AG2 = id("c", 4), AG3 = id("c", 5), AG_BRK1 = id("c", 6)
function world(): MemClient {
  const usr = (uid: string, t: string, location_id: string | null = null, team_id: string | null = null): Row => ({ id: uid, brokerage_id: BA, user_type: t, platform_role: null, location_id, team_id })
  const ag = (aid: string, uid: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: BA, team_id, location_id, is_active: true })
  return memSupabase({
    brokerages: [{ id: BA, plan_tier: "multi_location" }],
    locations: [{ id: LA1, brokerage_id: BA, status: "active", managing_broker_user_id: null }, { id: LA2, brokerage_id: BA, status: "active", managing_broker_user_id: null }],
    teams: [{ id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U_LEAD1, deleted_at: null }, { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U_LEAD2, deleted_at: null }],
    users: [usr(U_OWN, "broker_owner"), usr(U_BRK1, "broker", LA1), usr(U_LEAD1, "team_lead"), usr(U_LEAD2, "team_lead"), usr(U_AG1, "agent", LA1, TA1), usr(U_AG2, "agent", LA2, TA2), usr(U_AG3, "agent", LA1)],
    organization_members: [{ id: id("9", 1), brokerage_id: BA, user_id: U_OWN, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null }],
    agents: [ag(AG_L1, U_LEAD1, TA1, LA1), ag(AG_L2, U_LEAD2, TA2, LA2), ag(AG1, U_AG1, TA1, LA1), ag(AG2, U_AG2, TA2, LA2), ag(AG3, U_AG3, null, LA1), ag(AG_BRK1, U_BRK1, null, LA1)],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [],
  }, { uuidIds: true })
}

async function main() {
  console.log(`\nwave159-k1-guard — the shell, the seven journeys and the Command Center (modules from ${AT_BASE ? ROOT : "this tree"})`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__W159K1.React = React
  // A tree outside this checkout (the base) is compiled with the classic JSX transform, which reads a global React.
  G.React = React
  const REG = await load("lib/kernel/manager-registry.ts")
  const MANAGERS: Record<string, { label: string }> = REG.MANAGERS ?? {}
  const MANAGER_KEYS = Object.keys(MANAGERS)
  check("the manager registry loads (the English names every check reads)", MANAGER_KEYS.length > 0, REG.__err)

  // ── POSITIVE CONTROLS for the leak finder itself ──
  check("FINDER POSITIVE CONTROL — a rendered snake_case key, a manager key and a code name are each caught",
    leaks(visibleText("<p>Owner: <b>deal_coordinator</b> · capacityFor · twin.capacity.headroom(</p>"), MANAGER_KEYS).length >= 3)
  check("FINDER POSITIVE CONTROL — plain English (with a hyphen, an apostrophe, a dollar figure) reads clean",
    leaks(visibleText("<p>Today&#x27;s focus: a pre-listing deck, $12,500 at risk — Deal Coordinator</p>"), MANAGER_KEYS).length === 0)

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§A — the seven journeys over the one NAVIGATION_BY_ROLE: complete per role, lossless, nothing unclassified")
  const NAV = await load("app/config/navigation-config.ts")
  const group = fn(NAV, "groupNavigationByJourney"), sectionOf = fn(NAV, "navSectionOf"), navFor = fn(NAV, "getNavigationForRole")
  const JOURNEYS: Array<{ key: string; label: string; description: string }> = NAV.NAV_JOURNEYS ?? []
  const SECTIONS: Array<{ key: string; label: string }> = NAV.NAV_SECTIONS ?? []
  const ROLES = Object.keys(NAV.NAVIGATION_BY_ROLE ?? {})
  check("§A the journey grouping exists (groupNavigationByJourney, navSectionOf, NAV_JOURNEYS, NAV_SECTIONS)", !!group && !!sectionOf && JOURNEYS.length > 0 && SECTIONS.length > 0, NAV.__err ?? (AT_BASE ? "ABSENT AT BASE (the sidebar was one flat list per role)" : Object.keys(NAV)))
  const DIRECTIVE = ["Platform", "Tenant", "Acquisition", "Marketing", "Seller", "Deal", "People"]
  check("§A exactly SEVEN journeys, in the directive's order (Platform Control; Tenant/office administration; Acquisition & Signals; Marketing Content & Channel Studio; Seller & Buyer Experiences; Deal Desk/Compliance/Finance; People/Recruiting/Support/Education)",
    JOURNEYS.length === 7 && JOURNEYS.every((j, i) => j.label.startsWith(DIRECTIVE[i]) && j.description.length > 20), JOURNEYS.map((j) => j.label))
  const flat = (items: any[]): any[] => items.filter((i) => !i.divider)
  const sameItems = (a: any[], b: any[]) => a.length === b.length && a.every((x) => b.includes(x))
  const staffRoles: string[] = [], externalRoles: string[] = []
  const perRole: Record<string, string[]> = {}
  const problems: string[] = []
  if (group && sectionOf && navFor) {
    const cases: Array<{ label: string; roles: string[] }> = [...ROLES.map((r) => ({ label: r, roles: [r] })), { label: "broker+agent", roles: ["broker", "agent"] }, { label: "team_lead+agent", roles: ["team_lead", "agent"] }, { label: "contact+team_lead (staff wins)", roles: ["contact", "team_lead"] }]
    for (const c of cases) {
      const items = navFor(c.roles).sidebarItems as any[]
      const g = group(items, c.roles) as Array<{ key: string; label: string; items: any[] }> | null
      if (!g) { externalRoles.push(c.label); continue }
      staffRoles.push(c.label)
      perRole[c.label] = g.map((s) => s.key)
      const regrouped = g.flatMap((s) => s.items)
      if (!sameItems(regrouped, flat(items))) problems.push(`${c.label}: not lossless (${regrouped.length} grouped vs ${flat(items).length} in the menu)`)
      const other = g.find((s) => s.key === "other")
      if (other) problems.push(`${c.label}: unclassified ${other.items.map((i) => i.id).join(", ")}`)
      const order = g.map((s) => SECTIONS.findIndex((x) => x.key === s.key))
      if (order.some((n, i) => n < 0 || (i > 0 && n <= order[i - 1]))) problems.push(`${c.label}: sections out of order`)
      if (g.some((s) => s.items.length === 0)) problems.push(`${c.label}: an empty section is drawn`)
    }
    console.log(`    denominator: ${cases.length} role sets — ${staffRoles.length} staff (grouped), ${externalRoles.length} external (flat: ${externalRoles.join(", ")})`)
    for (const r of staffRoles) console.log(`      ${r}: ${perRole[r].join(" · ")}`)
    check("§A every staff role set: LOSSLESS (each menu item exactly once), NOTHING unclassified, sections in order, no empty section", problems.length === 0 && staffRoles.length >= 8, problems)
    const platformHolders = staffRoles.filter((r) => perRole[r].includes("platform"))
    check("§A the Platform control journey is platform staff's alone (superadmin), and platform staff have it", platformHolders.length === 1 && platformHolders[0] === "superadmin", platformHolders)
    check("§A the tenant-admin seats (broker, admin) carry Tenant & office administration", ["broker", "admin"].every((r) => perRole[r]?.includes("administration")), { broker: perRole.broker, admin: perRole.admin })
    const reached = new Set(staffRoles.flatMap((r) => perRole[r]))
    check("§A every one of the seven journeys is reached by at least one staff role (no journey is a dead heading)", JOURNEYS.every((j) => reached.has(j.key)), [...reached])
    check("§A the agent works in the client-facing journeys (acquisition, marketing, clients, deals, people) and never sees administration or platform",
      ["acquisition", "marketing", "clients", "deals", "people"].every((k) => perRole.agent?.includes(k)) && !perRole.agent?.includes("administration") && !perRole.agent?.includes("platform"), perRole.agent)
    check("§A external personas (contact, vendor, lender, title_agent) keep their short portal menu flat — no workspace journeys", ["contact", "vendor", "lender", "title_agent"].every((r) => externalRoles.includes(r)), externalRoles)
    check("§A a staff role that also holds a portal seat gets the staff grouping (contact+team_lead → grouped)", staffRoles.includes("contact+team_lead (staff wins)"))
    // POSITIVE CONTROLS — the finders above would see a defect.
    const agentItems = navFor(["agent"]).sidebarItems as any[]
    const withStray = [...agentItems, { id: "__no_such_item__", label: "Stray", href: "/stray" }]
    const gStray = group(withStray, ["agent"]) as any[]
    check("§A POSITIVE CONTROL — an item no journey claims lands in 'More' (the unclassified finder sees it; nothing is hidden at run time)", sectionOf({ id: "__no_such_item__", href: "/stray" }) === null && gStray.some((s) => s.key === "other" && s.items.some((i: any) => i.id === "__no_such_item__")))
    check("§A POSITIVE CONTROL — the lossless finder sees a dropped item", !sameItems(group(agentItems, ["agent"]).flatMap((s: any) => s.items).slice(1), flat(agentItems)))
  }

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§B — breadcrumbs, page context and the scope chip come only from the person's own menu; unknown never reads as everything")
  const crumbsFor = fn(NAV, "breadcrumbsFor"), pageCtx = fn(NAV, "shellPageContext"), chip = fn(NAV, "navScopeChip")
  check("§B the shell context exists (breadcrumbsFor, shellPageContext, navScopeChip)", !!crumbsFor && !!pageCtx && !!chip, AT_BASE ? "ABSENT AT BASE (the header had no breadcrumbs, no scope chip, no decisions count)" : Object.keys(NAV))
  if (crumbsFor && pageCtx && chip && navFor) {
    const broker = navFor(["broker"]).sidebarItems, agent = navFor(["agent"]).sidebarItems, adminNav = navFor(["admin"]).sidebarItems
    const cc = crumbsFor("/dashboard/admin/command-center", broker, ["broker"]) as Array<{ label: string; href?: string }>
    check("§B the broker on the Command Center reads a trail of their own menu's words, the last crumb (the page) not a link", cc.length >= 1 && !cc[cc.length - 1].href && cc.every((c) => c.label.length > 0), cc)
    const adminPath = (adminNav as any[]).map((i) => i.href).find((h: string | undefined) => h && h.startsWith("/dashboard/admin/") && !(agent as any[]).some((a: any) => a.href === h || (a.children ?? []).some((k: any) => k.href === h)))
    const asAdmin = adminPath ? crumbsFor(adminPath, adminNav, ["admin"]) : []
    const asAgent = adminPath ? crumbsFor(adminPath, agent, ["agent"]) : []
    const adminLabels = new Set((asAdmin as any[]).map((c) => c.label))
    check("§B an admin-only page names nothing from the admin menu in the AGENT's trail (POSITIVE CONTROL: the admin's own trail names it)",
      !!adminPath && asAdmin.length > 0 && !(asAgent as any[]).some((c) => adminLabels.has(c.label) && c.label !== "Home"), { adminPath, asAdmin, asAgent })
    check("§B a path in nobody's menu yields no trail (no invented crumbs)", crumbsFor("/no/such/page", broker, ["broker"]).length === 0)
    const unknown = pageCtx("/dashboard", broker, ["broker"]), counted = pageCtx("/dashboard", broker, ["broker"], 4)
    check("§B the decisions count is NULL while unknown (never a guessed zero) and the resolved number once known", !!unknown.decisions && unknown.decisions.count === null && counted.decisions?.count === 4, { unknown: unknown.decisions, counted: counted.decisions })
    const onCC = pageCtx("/dashboard/admin/command-center", broker, ["broker"])
    check("§B ONE primary next action — 'What needs you' to the person's own Command Center, absent on that page itself", unknown.primary?.label === "What needs you" && /command-center/.test(unknown.primary?.href ?? "") && onCC.primary === null, { off: unknown.primary, on: onCC.primary })
    check("§B contextual help: the page's journey with its one-line description, and Help & Support from the person's own menu", !!onCC.section?.description && onCC.section.description.length > 20 && !!onCC.help?.href, { section: onCC.section, help: onCC.help })
    const unk = chip({ kind: "unknown", narrowed: true }, ["broker"]), tenant = chip({ kind: "tenant", narrowed: false }, ["broker"]), one = chip({ kind: "offices", narrowed: true, officeCount: 1 }, ["broker"])
    check("§B the scope chip FAILS CLOSED: an unconfirmed scope reads 'Access not confirmed' (state unknown), never the whole brokerage (POSITIVE CONTROL: a recorded tenant grant does read 'Whole brokerage')",
      unk?.state === "unknown" && !/whole brokerage/i.test(`${unk?.label} ${unk?.detail}`) && tenant?.label === "Whole brokerage", { unk, tenant })
    check("§B the chip says how much in counts, never an office's or a team's name or id", one?.label === "One office" && !/[0-9a-f]{8}-/.test(JSON.stringify([unk, tenant, one])), one)
    // PIN MOVED, ASSERTION KEPT (wave 159 round QZ, lane FQ7): the platform words became ONE shared constant,
    // PLATFORM_SCOPE_WORDS ("Platform staff · all tenants"), which the platform pages' own badge also reads. The rule is the
    // same: platform staff read the PLATFORM words whatever tenant scope rides along — never the tenant's "Whole brokerage".
    const platformWords = (NAV as any).PLATFORM_SCOPE_WORDS?.label ?? "Platform"
    const staffChip = chip({ kind: "tenant" }, ["superadmin"])
    check("§B platform staff read the platform scope words whatever scope rides along", staffChip?.label === platformWords && /^Platform/.test(staffChip?.label ?? "") && !/whole brokerage/i.test(staffChip?.label ?? ""), staffChip)
  }

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§C — the sidebar, rendered: the journey headings, every menu link once, the current page marked")
  const SB = await load("app/components/layout/sidebar.tsx")
  if (fn(SB, "Sidebar") && navFor && group) {
    G.__W159K1.pathname = "/dashboard/admin/command-center"
    const nav = navFor(["broker"])
    const html = await quiet(() => renderToStaticMarkup(React.createElement(SB.Sidebar, { navigation: nav, userContext: { roles: ["broker"], firstName: "Fake", lastName: "Broker" }, badgeCounts: {} })))
    const h = typeof html === "string" ? html : ""
    const headings = [...h.matchAll(/<section[^>]*data-nav-section="([^"]+)"/g)].map((m) => m[1])
    const expected = (group(nav.sidebarItems, ["broker"]) as any[]).map((s) => s.key)
    check("§C the broker's sidebar draws one labelled section per journey they hold, in order", headings.join(",") === expected.join(","), { headings, expected, threw: (html as any).__threw })
    const hrefs = [...h.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1])
    const topHrefs = flat(nav.sidebarItems).map((i: any) => i.href).filter(Boolean)
    check("§C every top-level menu destination is a link in the rendered sidebar (nothing the role has is hidden)", topHrefs.every((x: string) => hrefs.includes(x)), topHrefs.filter((x: string) => !hrefs.includes(x)))
    check("§C the current page is marked aria-current=\"page\" and the nav is labelled", /aria-current="page"/.test(h) && /<nav[^>]*aria-label="Main"/.test(h))
    const leaked = leaks(visibleText(h), MANAGER_KEYS)
    check("§C the rendered sidebar's text holds no stored key or code name", leaked.length === 0, leaked)
    const portal = await quiet(() => renderToStaticMarkup(React.createElement(SB.Sidebar, { navigation: navFor(["contact"]), userContext: { roles: ["contact"], firstName: "Fake", lastName: "Client" }, badgeCounts: {} })))
    check("§C a client's portal sidebar stays flat (no journey sections)", typeof portal === "string" && !/data-nav-section/.test(portal) && /<a /.test(portal), typeof portal === "string" ? undefined : portal)
  } else check("§C the sidebar renders journeys", false, SB.__err ?? "Sidebar or the grouping is absent")

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§D — the Command Center and the agent home, rendered: plain English only, the manager's English name, fail closed")
  const EF = await load("app/dashboard/admin/command-center/exceptions-first-panel.tsx")
  const EXC = await load("lib/kernel/exceptions-first.ts")
  const NOW = new Date("2026-03-04T12:00:00Z")
  const ev = (table: string) => ({ table, filter: "status = open", count: 1, via: "loadCommandCenter → composeExceptionCenter()", ids: [id("d", 1)] })
  const cat = (key: string, status: "published" | "refused" | "withheld", count: number, reason: string | null = null) =>
    ({ key, label: EXC.EXCEPTION_CATEGORIES?.[key]?.label ?? key, reader: EXC.EXCEPTION_CATEGORIES?.[key]?.reader ?? "", status, count, reason, blindSpot: status === "published" ? "voice_calls are not ledgered (capacityFor)" : null, door: EXC.EXCEPTION_CATEGORIES?.[key]?.door ?? { label: "Open", href: "/dashboard" } })
  // THE DIRTY FIXTURE — every free-text field the kernel fills carries the kind of string the kernel really writes.
  const dirtyView = {
    headline: "12 activities occurred since your last visit. You need to care about 3.",
    scope: "brokerage",
    activity: { status: "counted", total: 12, windowStart: "2026-03-03T12:00:00Z", windowEnd: "2026-03-04T12:00:00Z", windowSource: "last_visit", denominator: "agent_action_ledger rows (actor_type system|manager)", buckets: [], unbucketed: 0, blindSpots: ["voice_calls not ledgered"] },
    exceptions: [
      { rank: 1, key: "transaction_at_risk:1", category: "transaction_at_risk", severity: "critical", title: "12 Oak St — deal_health 41 (critical)", why: "calculateDealHealth scored it below the at_risk floor", count: 1, exposureCents: 1_250_000, oldestAt: "2026-03-02T12:00:00Z", evidence: ev("deal_health_scores"), door: { label: "Open the at-risk deals", href: "/dashboard/transactions" } },
      { rank: 2, key: "campaign_overspend:1", category: "campaign_overspend", severity: "high", title: "Spring farm campaign is over budget", why: "ad_campaigns.daily_budget × ad_performance.spend exceeded", count: 1, exposureCents: 40_000, oldestAt: "2026-03-04T07:00:00Z", evidence: ev("ad_campaigns"), door: { label: "Review ad spend", href: "/dashboard/ads" } },
      { rank: 3, key: "os_health:1", category: "os_health", severity: "medium", title: "cron_execution_logs: 2 failed", why: "heartbeat() saw a timeout", count: 2, exposureCents: null, oldestAt: null, evidence: ev("self_heal_events"), door: { label: "open_exception_center", href: "/dashboard/admin/exceptions" } },
    ],
    categories: [cat("transaction_at_risk", "published", 1), cat("campaign_overspend", "published", 1), cat("os_health", "published", 1), cat("billing_anomaly", "refused", 0, "billing_invoices read refused: 42501"), cat("agent_capacity", "withheld", 0, "capacityFor has no team column")],
    handledAutomatically: { total: 12, buckets: [{ key: "ai_isa", label: "ai_isa follow-ups", count: 9, byStatus: { executed: 7, failed: 2 } }, { key: "listing_media", label: "Listing media refreshed", count: 3, byStatus: { completed: 3 } }], unbucketed: 0 },
  }
  const dirtyStrings = [dirtyView.exceptions.map((x) => `${x.title} ${x.why} ${x.door.label}`).join(" "), dirtyView.handledAutomatically.buckets[0].label, ...dirtyView.categories.map((c) => c.reason ?? "")].join(" ")
  check("§D POSITIVE CONTROL — the fixture's kernel strings DO carry stored keys and code names (so a clean render proves the panel cleaned them)", leaks(dirtyStrings, MANAGER_KEYS).length >= 6, leaks(dirtyStrings, MANAGER_KEYS))
  const shapeFn = fn(EF, "commandCenterRoleShape")
  if (fn(EF, "ExceptionsFirstPanel") && !EXC.__err) {
    const render = (props: any) => quiet(() => renderToStaticMarkup(React.createElement(EF.ExceptionsFirstPanel, { now: NOW, shape: "brokerage", scopeLabel: "Brokerage — all locations", ...props })))
    const html = await render({ view: dirtyView })
    const h = typeof html === "string" ? html : ""
    const text = visibleText(h)
    const leaked = leaks(text, MANAGER_KEYS)
    check("§D the rendered Command Center panel shows NO snake_case key, NO manager key and NO code token — though every kernel string it was handed carried one",
      h.length > 0 && leaked.length === 0, typeof html === "string" ? leaked : html)
    const owner = (k: string) => MANAGERS[EXC.EXCEPTION_CATEGORIES?.[k]?.owner]?.label ?? "?"
    check("§D the next best action names its ASSIGNED MANAGER by the registry's English name (and every ranked row's manager the same way)",
      /Next best action/.test(text) && /Assigned manager/.test(text) && ["transaction_at_risk", "campaign_overspend", "os_health"].every((k) => text.includes(owner(k))), ["transaction_at_risk", "campaign_overspend", "os_health"].map(owner))
    check("§D 'what matters right now' is answered in full: situation (title + why), source, how long it has waited, money at risk, the person's part, and a one-click door",
      /Source/.test(text) && /Waiting\s+2 days/.test(text) && /\$12,500/.test(text) && /Your part:/.test(text) && /href="\/dashboard\/transactions"/.test(h), text.slice(0, 400))
    // PIN MOVED, RULE KEPT (wave 159 round QZ, lane FR-A): "Needs you" is still the loader's number, now the SUM of what the
    // ranked rows stand for (1 + 1 + the os_health row's 2 failed jobs = 4) — the review read "1 item needs you" beside "2
    // approvals past the SLA" and asked for ONE number. needsYouCount (exceptions-first-panel.tsx) is the rule.
    check("§D four stat cards from the loader's numbers (Needs you 4 = 1 + 1 + 2 · Money at risk $12,900 · Oldest waiting · Handled automatically 12)",
      /Needs you\s+4/.test(text) && /Money at risk\s+\$12,900/.test(text) && /Oldest waiting\s+2 days/.test(text) && /Handled automatically\s+12/.test(text), text.slice(0, 600))
    check("§D an area that could not be read is SAID and not counted as clear; a withheld one says why", /Billing anomalies could not be read right now, so it is not counted as clear/.test(text) && /Agent capacity problems is not shown in this view/.test(text))
    const nullHtml = await render({ view: null })
    const nt = typeof nullHtml === "string" ? visibleText(nullHtml) : ""
    check("§D FAIL CLOSED — a view the loader could not build reads 'could not be ranked', never 'Nothing needs you' (POSITIVE CONTROL: an empty readable view does say it)",
      /could not be ranked/.test(nt) && !/Nothing needs you/.test(nt) && await (async () => { const e = await render({ view: { ...dirtyView, exceptions: [], categories: dirtyView.categories.filter((c) => c.status === "published") } }); return typeof e === "string" && /Nothing needs you right now/.test(visibleText(e)) })(), nt.slice(0, 300))
    if (shapeFn) {
      const shapes = ["solo", "team", "brokerage", "multi_office_owner", "office_broker", "platform"]
      // One at a time: quiet() swaps the console, so two overlapping renders would restore each other's silence.
      const rendered: boolean[] = []
      for (const s of shapes) { const r = await render({ view: dirtyView, shape: s }); rendered.push(typeof r === "string" && r.includes(`data-role-shape="${s}"`) && leaks(visibleText(r), MANAGER_KEYS).length === 0) }
      check("§D every role shape renders its own lens with the same plain-English guarantee", rendered.every(Boolean), Object.fromEntries(shapes.map((s, i) => [s, rendered[i]])))
      const held = await render({ view: dirtyView, shape: "office_broker", scopeHeld: "Your access could not be confirmed." })
      check("§D a held scope says so beside the view (the filter is held until access is confirmed)", typeof held === "string" && /filter is held until your access can be confirmed/.test(visibleText(held)))
    }
  } else check("§D the Command Center panel renders", false, EF.__err ?? EXC.__err)

  const FC = await load("app/components/shell/todays-focus-card.tsx")
  if (fn(FC, "TodaysFocusCard")) {
    const brief = {
      userId: "u", userType: "agent", brokerageId: BA, briefingDate: "2026-03-04", summary: "Two things need you.", generatedAt: "2026-03-04T08:00:00Z",
      priorities: [
        { id: "pending-approvals", title: "3 approvals waiting", body: "Two follow-ups and a price note are drafted for you.", severity: "high", manager: "campaign_orchestrator", ctas: [{ label: "Review", href: "/dashboard/approvals" }] },
        { id: "stuck-deal-1", title: "12 Oak St has stalled", body: "No activity in 9 days.", severity: "medium", manager: "deal_coordinator" },
        { id: "call-1", title: "Call Bea", body: "She asked about the school district.", severity: "low" },
      ],
      metrics: [{ label: "Active clients", value: 14 }],
    }
    const html = await quiet(() => renderToStaticMarkup(React.createElement(FC.TodaysFocusCard, { brief })))
    const h = typeof html === "string" ? html : ""
    const text = visibleText(h)
    check("§D the agent home leads with ONE next best action card, its assigned manager by English name", /data-next-best-action/.test(h) && text.includes(MANAGERS.campaign_orchestrator?.label ?? "?"), AT_BASE ? "ABSENT AT BASE (no next-best-action card; the owner key was not shown in words)" : text.slice(0, 300))
    const leaked = leaks(text, MANAGER_KEYS)
    check("§D the rendered agent home card shows no manager key, snake_case key or code name", h.length > 0 && leaked.length === 0, typeof html === "string" ? leaked : html)
  } else check("§D the agent home focus card renders", false, FC.__err)

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§E — the office filter over the REAL 159A0 list scope: the owner keeps every office; an office broker never sees another; refused = nothing")
  const OV = await load("lib/auth/agent-work-oversight.ts")
  const listScope = fn(OV, "resolveAgentWorkListScope"), cut = fn(EF, "commandCenterScopeOptions")
  check("§E the scope filter exists beside the panel (commandCenterScopeOptions) and the 159A0 resolver loads", !!cut && !!listScope, AT_BASE ? "ABSENT AT BASE (the drill-down offered every office the C34 hierarchy listed)" : { ov: OV.__err, ef: EF.__err })
  const OPTIONS = [
    { value: "all", label: "Whole brokerage" }, { value: `location:${LA1}`, label: "Office — North" }, { value: `location:${LA2}`, label: "Office — South" },
    { value: `team:${TA1}`, label: "Team — North" }, { value: `team:${TA2}`, label: "Team — South" },
    { value: `agent:${U_AG1}`, label: "Agent — One" }, { value: `agent:${U_AG2}`, label: "Agent — Two" }, { value: `agent:${U_AG3}`, label: "Agent — Three" },
    { value: `brokerage:${BA}`, label: "A kind the filter does not know" },
  ]
  const OTHER_OFFICE = [`location:${LA2}`, `team:${TA2}`, `agent:${U_AG2}`]
  const leakedFor = (offered: Array<{ value: string }>, forbidden: string[]) => offered.filter((o) => forbidden.includes(o.value)).map((o) => o.value)
  if (cut && listScope) {
    G.__W159K1.mem = world()
    const ls = async (userId: string, userType: string) => quiet(() => listScope(G.__W159K1.db(), { userId, brokerageId: BA, userType })) as Promise<any>
    const own = await ls(U_OWN, "broker_owner"), brk = await ls(U_BRK1, "broker"), lead = await ls(U_LEAD1, "team_lead"), agent = await ls(U_AG1, "agent")
    check("§E the four seats resolve through the real resolver (owner tenant · office-1 broker offices · team-1 lead teams · agent own)",
      own?.scope?.kind === "tenant" && brk?.scope?.kind === "offices" && lead?.scope?.kind === "teams" && agent?.scope?.kind === "own", { own: own?.scope?.kind ?? own, brk: brk?.scope?.kind ?? brk, lead: lead?.scope?.kind ?? lead, agent: agent?.scope?.kind ?? agent })
    const vOwn = cut(OPTIONS, own.scope).map((o: any) => o.value), oBrk = cut(OPTIONS, brk.scope), oLead = cut(OPTIONS, lead.scope), oAgent = cut(OPTIONS, agent.scope)
    check("§E POSITIVE — the multi-office owner keeps EVERY office, team and agent option (the office filter is theirs)", OPTIONS.every((o) => vOwn.includes(o.value)), vOwn)
    check("§E POSITIVE CONTROL — without the filter the office-1 broker WOULD be offered the other office, its team and its agent (the leak finder sees them)", leakedFor(OPTIONS, OTHER_OFFICE).length === 3)
    check("§E NEGATIVE — the office-1 broker is offered their own office and its agents, and NOTHING of the other office (no office, team or agent of it)",
      leakedFor(oBrk, OTHER_OFFICE).length === 0 && oBrk.some((o: any) => o.value === `location:${LA1}`) && oBrk.some((o: any) => o.value === `agent:${U_AG1}`) && oBrk.some((o: any) => o.value === "all"), oBrk.map((o: any) => o.value))
    check("§E NEGATIVE — the team-1 lead is offered their team and its agent only (not the other team, not the other office, not office 1's teamless agent)",
      leakedFor(oLead, [...OTHER_OFFICE, `location:${LA1}`, `agent:${U_AG3}`]).length === 0 && oLead.some((o: any) => o.value === `team:${TA1}`), oLead.map((o: any) => o.value))
    check("§E NEGATIVE — an agent's own scope offers no other person, team or office", leakedFor(oAgent, [...OTHER_OFFICE, `location:${LA1}`, `team:${TA1}`, `agent:${U_AG3}`]).length === 0, oAgent.map((o: any) => o.value))
    check("§E a value of a kind the filter does not know is never offered to a narrowed seat", ![oBrk, oLead, oAgent].some((l) => l.some((o: any) => o.value.startsWith("brokerage:"))))
    const allLabel = (l: any[]) => String(l.find((o: any) => o.value === "all")?.label ?? "")
    check("§E a narrowed seat's default view is never CALLED the whole brokerage (POSITIVE CONTROL: the owner's still is)",
      [oBrk, oLead, oAgent].every((l) => allLabel(l) !== "" && !/whole brokerage/i.test(allLabel(l))) && /whole brokerage/i.test(allLabel(cut(OPTIONS, own.scope))),
      [oBrk, oLead, oAgent].map(allLabel))
    G.__W159K1.refuse = "agents"
    const refused = await ls(U_BRK1, "broker")
    G.__W159K1.refuse = null
    const oRefused = cut(OPTIONS, refused?.ok ? refused.scope : null)
    check("§E FAIL CLOSED — a refused roster read is { ok: false } and the filter then offers ONLY the default view (POSITIVE CONTROL: the same seat resolved above)",
      refused?.ok === false && oRefused.length === 1 && oRefused[0].value === "all", { refused, oRefused })
    check("§E FAIL CLOSED — the lead desk and a seat with no scope are offered only the default view", ["lead_desk", "none"].every((k) => { const r = cut(OPTIONS, { ...brk.scope, kind: k }); return r.length === 1 && r[0].value === "all" }))
    const permissive = (o: typeof OPTIONS) => o
    check("§E POSITIVE CONTROL — a permissive filter (returns what it is given) is caught by the same finder", leakedFor(permissive(OPTIONS), OTHER_OFFICE).length > 0)
  }
  if (shapeFn) {
    const s = (x: any) => shapeFn({ isPlatform: false, planTier: "brokerage", multiLocation: false, listScopeKind: "tenant", leadsTeam: false, ...x })
    check("§E the FOUR role shapes come from real facts: solo agent + assistant (plan solo_agent) · team leader (plan team, or a team lead) · brokerage with office staff · multi-office owner (multi-office + tenant scope)",
      s({ planTier: "solo_agent", listScopeKind: "own" }) === "solo" && s({ planTier: "team" }) === "team" && s({ leadsTeam: true, listScopeKind: "teams" }) === "team" && s({}) === "brokerage" && s({ multiLocation: true }) === "multi_office_owner")
    check("§E a multi-office seat whose scope is NOT tenant-wide (offices, unknown, refused) is an OFFICE BROKER — never the owner's shape", s({ multiLocation: true, listScopeKind: "offices" }) === "office_broker" && s({ multiLocation: true, listScopeKind: null }) === "office_broker")
    check("§E platform staff are their own shape, whatever else is true", s({ isPlatform: true, multiLocation: true }) === "platform")
  } else check("§E the four role shapes are derived (commandCenterRoleShape)", false, AT_BASE ? "ABSENT AT BASE (one shape for every seat)" : EF.__err)

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§F — the page wiring (stripped source): the SESSION viewer's scope cuts the options BEFORE a ?view= is validated")
  const page = code("app/dashboard/admin/command-center/page.tsx")
  const order = (src: string) => { const a = src.search(/commandCenterScopeOptions\(\s*scopeOptions\s*,\s*listScope\s*\)/), b = src.search(/scopeOptions\.some\(\s*\(o\)\s*=>\s*o\.value\s*===\s*view\s*\)/); return a >= 0 && b >= 0 && a < b }
  check("§F the list scope is resolved for the SESSION viewer (user.id, the session brokerageId) — never a parameter", /resolveAgentWorkListScope\(\s*createServiceClient\(\)\s*,\s*\{\s*userId:\s*user\.id\s*,\s*brokerageId\s*,\s*userType\s*\}\s*\)/.test(page), AT_BASE ? "ABSENT AT BASE" : undefined)
  check("§F the options are cut to the list scope BEFORE ?view= is checked against them (so a typed URL cannot reach a dropped office)", order(page))
  check("§F POSITIVE CONTROL — the order finder sees the cut placed AFTER the check", !order("if (view && scopeOptions.some((o) => o.value === view)) {}\nscopeOptions.splice(0, 9, ...commandCenterScopeOptions(scopeOptions, listScope))"))
  check("§F a refused scope holds the switcher (canSwitch requires no refusal) and the panel is told why", /canSwitch\s*=\s*[^\n]*!listScopeRefusal/.test(page) && /<ExceptionsFirstPanel\b[^>]*scopeHeld=\{listScopeRefusal\}/.test(page))
  check("§F the role shape is computed from the resolved list scope and handed to the panel", /commandCenterRoleShape\(\{[\s\S]{0,300}listScopeKind:\s*listScope\?\.kind\s*\?\?\s*null/.test(page) && /<ExceptionsFirstPanel\b[^>]*shape=\{roleShape\}/.test(page))
  check("§F the panel is ALWAYS rendered first (a view that could not be built is said, never a missing card)", /<ExceptionsFirstPanel\b[^>]*view=\{data\.exceptionsFirst\}/.test(page) && !/data\.exceptionsFirst\s*&&\s*\(\s*<div[^>]*>\s*<ExceptionsFirstPanel/.test(page))

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§G — the shell's one display vocabulary (plain-label)")
  const PL = await load("app/components/layout/plain-label.ts")
  const pl = fn(PL, "plainLabel")
  if (pl) {
    check("§G a mapped value reads its English, in either case the store keeps it (closed_won · PROPOSED)", pl(PL.STATUS_LABEL, "closed_won") === "Closed — won" && pl(PL.STATUS_LABEL, "PROPOSED") === "Proposed")
    check("§G a manager key reads the registry's English name", pl({}, "deal_coordinator") === MANAGERS.deal_coordinator?.label)
    check("§G an unknown key reads as a sentence of its words — never the key, never blank; no value reads the fallback", pl({}, "objection_handling") === "Objection handling" && pl({}, "") === "Not recorded" && pl({}, null, "Unknown") === "Unknown")
    const sample = ["pending_owner_counsel_approval", "ai_isa", "UNDER_CONTRACT", "closed_lost", "sms"].map((v) => pl(PL.STATUS_LABEL, v)).join(" ")
    check("§G nothing the vocabulary returns is a stored key (POSITIVE CONTROL: the finder flags the raw inputs)", leaks(sample, MANAGER_KEYS).length === 0 && leaks("pending_owner_counsel_approval ai_isa", MANAGER_KEYS).length === 2, sample)
  } else check("§G the shell's display vocabulary exists", false, PL.__err ?? (AT_BASE ? "ABSENT AT BASE" : "no plainLabel"))

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§H — the shell's colour pairs, MEASURED light and dark (WCAG 2.2 AA: 4.5:1 for text, 3:1 for the focus ring)")
  const css = raw("app/globals.css")
  const block = (sel: string): Map<string, string> => {
    const m = new Map<string, string>()
    const b = new RegExp(`(^|\\n)${sel.replace(".", "\\.")}\\s*\\{([^}]*)\\}`).exec(css)?.[2] ?? ""
    for (const d of b.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) m.set(d[1], d[2].trim())
    return m
  }
  type RGB = [number, number, number]
  const hsl = (v: string | undefined): RGB | null => {
    const m = /^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/.exec((v ?? "").trim())
    if (!m) return null
    const hh = Number(m[1]) / 360, s = Number(m[2]) / 100, l = Number(m[3]) / 100
    if (s === 0) return [l, l, l]
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q
    const f = (t: number) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p }
    return [f(hh + 1 / 3), f(hh), f(hh - 1 / 3)]
  }
  const lum = ([r, g, b]: RGB) => { const c = (x: number) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b) }
  const ratio = (a: RGB, b: RGB) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
  const over = (fg: RGB, alpha: number, bg: RGB): RGB => [0, 1, 2].map((i) => fg[i] * alpha + bg[i] * (1 - alpha)) as RGB
  check("§H POSITIVE CONTROL — the arithmetic gives 21:1 for black on white, 1:1 for white on white, and a 10% tint sits between its parts", Math.abs(ratio([0, 0, 0], [1, 1, 1]) - 21) < 0.01 && Math.abs(ratio([1, 1, 1], [1, 1, 1]) - 1) < 1e-9 && over([0, 0, 0], 0.1, [1, 1, 1])[0] === 0.9)
  const light = block(":root"), dark = block(".dark")
  const NEW_TOKENS = ["canvas", "brand-navy", "brand-cyan", "brand-blue", "sidebar-muted-foreground"]
  check("§H the shell's tokens are defined for light and dark (canvas, brand navy/cyan/blue, muted sidebar text) and themed for Tailwind", NEW_TOKENS.every((t) => hsl(light.get(t)) && hsl(dark.get(t) ?? light.get(t))) && NEW_TOKENS.every((t) => css.includes(`--color-${t}: hsl(var(--${t}))`)) && /--radius-panel:\s*18px/.test(css), NEW_TOKENS.filter((t) => !hsl(light.get(t))))
  /** darkFg: the class the markup switches to under `dark:` (the pill reads near-black text on dark mode's brighter red). */
  type Pair = { name: string; fg: string; darkFg?: string; bg: string; alpha?: number; on?: string; min: number }
  const PAIRS: Pair[] = [
    { name: "sidebar text on the navy sidebar", fg: "sidebar-foreground", bg: "sidebar", min: 4.5 },
    { name: "journey heading (muted) on the sidebar", fg: "sidebar-muted-foreground", bg: "sidebar", min: 4.5 },
    { name: "current page text on its highlight", fg: "sidebar-primary-foreground", bg: "sidebar-primary", min: 4.5 },
    { name: "the sidebar focus ring against the sidebar", fg: "sidebar-ring", bg: "sidebar", min: 3 },
    { name: "body text on the canvas", fg: "foreground", bg: "canvas", min: 4.5 },
    { name: "secondary text on the canvas", fg: "muted-foreground", bg: "canvas", min: 4.5 },
    { name: "a link (primary) on the canvas", fg: "primary", bg: "canvas", min: 4.5 },
    { name: "a link (primary) on a white panel", fg: "primary", bg: "card", min: 4.5 },
    { name: "button text on the primary button", fg: "primary-foreground", bg: "primary", min: 4.5 },
    { name: "the cyan eyebrow on a panel", fg: "brand-cyan", bg: "card", min: 4.5 },
    { name: "the role pill (primary on a 10% primary tint)", fg: "primary", bg: "primary", alpha: 0.1, on: "card", min: 4.5 },
    { name: "the 'Act today' pill (warning on a 10% tint)", fg: "warning", bg: "warning", alpha: 0.1, on: "card", min: 4.5 },
    { name: "the 'This week' pill (info on a 10% tint)", fg: "info", bg: "info", alpha: 0.1, on: "card", min: 4.5 },
    { name: "the 'Needs you now' pill and the count badges (destructive)", fg: "destructive-foreground", darkFg: "background", bg: "destructive", min: 4.5 },
    { name: "a critical focus item's red label on its plain panel", fg: "destructive", bg: "card", min: 4.5 },
    { name: "a high focus item's label on its 5% warning tint", fg: "warning", bg: "warning", alpha: 0.05, on: "card", min: 4.5 },
    { name: "a medium focus item's label on its 5% info tint", fg: "info", bg: "info", alpha: 0.05, on: "card", min: 4.5 },
    { name: "a low focus item's label on its muted panel", fg: "muted-foreground", bg: "muted", alpha: 0.5, on: "card", min: 4.5 },
  ]
  // The markup must carry the dark switch the measurement assumes — else dark mode shows the 3.6:1 pair.
  const darkSwitch = ["app/dashboard/admin/command-center/exceptions-first-panel.tsx", "app/components/layout/sidebar.tsx", "app/components/layout/header.tsx"]
    .filter((f) => !/bg-destructive[^"'`]*text-destructive-foreground[^"'`]*dark:text-background/.test(raw(f)))
  check("§H every solid red pill and badge in the shell switches to near-black text in dark mode (the pair measured below)", darkSwitch.length === 0, darkSwitch)
  const measured: string[] = [], low: string[] = []
  for (const [mode, vars] of [["light", light], ["dark", dark]] as const) {
    const get = (t: string) => hsl(vars.get(t) ?? light.get(t))
    for (const p of PAIRS) {
      const fg = get(mode === "dark" && p.darkFg ? p.darkFg : p.fg), base = get(p.bg), card = get(p.on ?? p.bg)
      if (!fg || !base || !card) { low.push(`${mode} ${p.name}: token missing`); continue }
      const bg = p.alpha ? over(base, p.alpha, card) : base
      const r = ratio(fg, bg)
      measured.push(`${mode} ${p.name} ${r.toFixed(2)}`)
      if (r < p.min) low.push(`${mode} ${p.name}: ${r.toFixed(2)} < ${p.min}`)
    }
  }
  console.log(`    measured ${measured.length} pairs:\n      ${measured.join("\n      ")}`)
  check(`§H every shell pair meets its minimum in light AND dark (${PAIRS.length} pairs × 2 modes)`, low.length === 0, low)

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_K1_PASS" : "WAVE159_K1_FAIL")
  if (failed) console.log(`FAILED:\n  · ${fails.join("\n  · ")}`)
  console.log(`BLIND SPOTS
  · §A/§B read the menu definition (NAVIGATION_BY_ROLE through getNavigationForRole) for each canonical role and three staff
    unions; scopeNavigation's office narrowing is held by wave158-k-guard §B, not re-proved here.
  · §C renders the sidebar; the header, the mobile drawer and the bottom bar are not rendered here (they need the live shell
    context) — their pure inputs are §B's, and the screenshots (scripts/wave159-k1-screens.ts) render them.
  · §D renders two surfaces with a fixture whose strings are shaped like the kernel's; the Command Center's other cards
    (managers, approvals, missions, twin) are covered by the COPY-AUDIT rows applied in their files, not by a render here.
  · §E drives the real 159A0 resolver on an in-memory tenant; the live organization_members grants and the page's own
    hierarchy read (C34) are not exercised. §F reads the page's stripped source, not a rendered request.
  · §H measures the pairs this lane introduced or now relies on; the primitive pairs are test:ui-palette-contrast's. Tenant
    brand colours (resolve-brand-context) are not measured here.`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_K1_FAIL`); process.exit(1) })
