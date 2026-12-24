/**
 * scripts/preview/route-manifest.ts — THE ROUTE MANIFEST (wave 159 round QZ, lane QU0; DIRECTIVE §8: "Record
 * route/role/width/data/state coverage so a missing screen cannot disappear").
 *
 * One row for EVERY app/**\/page.tsx: its route, its product family, the seats that reach it, the four states a person can
 * meet on it (loaded / empty / error / denied) with the source evidence for each, and whether the preview harness can
 * capture it (planned in ./pages.ts, capturable but unplanned, a redirect, or a dynamic route that needs a fixture id).
 *
 *   npx tsx scripts/preview/route-manifest.ts           → CHECK: the committed doc equals a fresh build from the tree, every
 *                                                         page.tsx is in it exactly once, every family is assigned and has
 *                                                         a capture plan, and every must-capture screen is planned.
 *   npx tsx scripts/preview/route-manifest.ts --write   → regenerate docs/operations/WAVE159-ROUTE-MANIFEST.md
 *
 * HOW EACH COLUMN IS DERIVED (published in the doc beside the numbers):
 *   · family — the first FAMILY_RULES pattern the route matches (ordered; "Unassigned" fails the check, so a new route
 *     family cannot slip in unclassified);
 *   · roles — the seats whose own menu (app/config/navigation-config.ts NAVIGATION_BY_ROLE) links the route or an ancestor
 *     section of it, plus "platform staff" when the page or a layout above it runs a platform gate, plus "public" when the
 *     proxy (app/constants/auth.ts classifyProxyPath) serves it without a session;
 *   · states — read from the page, its colocated files and the layouts / error boundaries above it, comments STRIPPED
 *     (scripts/strip-comments.ts — a tombstone is not code);
 *   · capture — a plan in ./pages.ts whose path matches the route.
 * These are SOURCE signals, not renders: "empty: yes" means the page carries an empty-state branch, not that it was seen.
 * NEVER imported by app/ or lib/.
 */

import { readFileSync, readdirSync, statSync, existsSync, writeFileSync } from "node:fs"
import { join, dirname, relative, sep } from "node:path"
import { stripComments } from "../strip-comments"

export const MANIFEST_DOC = "docs/operations/WAVE159-ROUTE-MANIFEST.md"

// ─── Families ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Ordered: the first match wins, so a specific family (billing, telephone, website) is listed before the admin catch-all. */
export const FAMILY_RULES: ReadonlyArray<readonly [string, RegExp]> = [
  ["Platform staff (tenant directory, drill-down, operations)", /^\/dashboard\/(superadmin|system|support)(\/|$)|^\/seed(\/|$)/],
  ["Command Center and approvals", /^\/dashboard\/admin\/command-center(\/|$)|^\/approvals(\/|$)|^\/dashboard\/briefing(\/|$)|^\/mobile\/approvals(\/|$)/],
  ["Billing, plan and seats", /(^|\/)(billing|subscriptions?|seats|usage-metrics|pricing|own-plan)(\/|$)/],
  ["Video", /^\/dashboard\/videos?(\/|$)|^\/video-assistant(\/|$)/],
  ["Telephone", /(^|\/)(phone|phone-settings|numbers|voice|voice-intelligence|calls?)(\/|$)/],
  ["Website, public pages and widgets", /^\/(site|widget|embed|l|p|v|lm|listing|home-value|open-house|blog|qr|trust|privacy|legal|unsubscribe|reviews)(\/|$)|^\/listings\/\[|(^|\/)(branding|embeds|widget|website|domain-coherence)(\/|$)/],
  ["Sign-in, sign-up and account entry", /^\/$|^\/(login|signup|auth|get-started|demo|vendor-invite|search)(\/|$)/],
  ["Onboarding and setup", /^\/(dashboard\/)?onboarding(\/|$)|^\/dashboard\/getting-started(\/|$)/],
  ["Contact portal (buyer and seller)", /^\/portal(\/|$)/],
  ["Vendor portal", /^\/vendor(\/|$)/],
  ["Lender portal", /^\/lender(\/|$)/],
  ["Title portal", /^\/title(\/|$)/],
  ["Mobile", /^\/mobile(\/|$)/],
  ["Settings (tenant and personal)", /^\/(dashboard\/)?settings(\/|$)/],
  ["Tenant administration (users, roles, offices, AI managers)", /^\/(dashboard\/)?admin(\/|$)|^\/dashboard\/(brokerage|teams?)(\/|$)|^\/team(\/|$)/],
  ["Leads and ISA", /^\/leads(\/|$)|^\/dashboard\/(isa|ai-isa|acquisition|buyers|credit-pipeline)(\/|$)|^\/(buyer-intake|credit-pipeline)(\/|$)/],
  ["Contacts and relationships (CRM)", /^\/(crm|sphere|past-clients|lifetime-customers|referrals|referral-partners|gifts)(\/|$)|^\/dashboard\/(sphere|referrals|gifts|reputation)(\/|$)/],
  ["Listings and showings", /^\/(listings|properties|showings)(\/|$)|^\/dashboard\/(listings|showings|open-houses?|listing-appointments|cma|market-insights)(\/|$)/],
  ["Deals, documents and coordination", /^\/(transactions?|offers|documents|forms)(\/|$)|^\/dashboard\/(transactions|offers|documents|forms|buyer-broker-agreements|coordinator|coordination)(\/|$)/],
  ["Campaigns and ads", /^\/dashboard\/campaigns(\/|$)/],
  ["Marketing and content", /^\/dashboard\/(marketing|content|social)(\/|$)|^\/(content-studio|newsletters|social-planner|workflows)(\/|$)/],
  ["Communications and inbox", /^\/dashboard\/(communications|inbox|chat)(\/|$)|^\/notifications(\/|$)/],
  ["Financials", /^\/(dashboard\/)?financials(\/|$)|^\/dashboard\/(income-truth|wealth)(\/|$)/],
  ["Compliance", /^\/(dashboard\/)?compliance(\/|$)|^\/dashboard\/fraud-network(\/|$)/],
  ["Intelligence and reports", /^\/(dashboard\/)?(intelligence|analytics)(\/|$)|^\/dashboard\/(intelligence-report|reports|reporting|insights|patterns|diagnosis|ai-quality|operations|recruiting-roi|leaderboard|team-heatmap|stale|overdue)(\/|$)/],
  ["Team, coaching and learning", /^\/(academy|recruiting)(\/|$)|^\/dashboard\/(coaching|education|challenges|meetings|jobs|motivation|goals)(\/|$)/],
  ["Agent workspace (home, tasks, calendar, tools)", /^\/dashboard(\/|$)|^\/(tasks|calendar|support|intelligence)(\/|$)/],
]
export const UNASSIGNED = "Unassigned"

/** PURE — the family a route belongs to. */
export function familyOf(route: string): string {
  for (const [name, re] of FAMILY_RULES) if (re.test(route)) return name
  return UNASSIGNED
}

/**
 * Screens the round-Z review and the directive named as missing from the captures. Each must be PLANNED (a PagePlan whose
 * path matches the route), or the check fails — they cannot quietly drop out again.
 */
export const MUST_CAPTURE: readonly string[] = [
  "/dashboard/superadmin/brokerages",
  "/dashboard/superadmin/brokerages/[id]",
  "/settings/users",
  "/dashboard/admin/users",
  "/settings/billing",
  "/dashboard/admin/billing",
  "/dashboard/superadmin/subscriptions",
  "/settings/branding",
  "/site/[slug]",
  "/settings/phone",
  "/dashboard/admin/phone-settings",
  "/dashboard/videos/create",
  "/dashboard/campaigns/ads",
  "/dashboard/settings/twin-studio",
  "/dashboard/admin/command-center",
]

// ─── The tree ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Every app/**\/page.tsx under `root`, as repo-relative paths with forward slashes, sorted. */
export function listPageFiles(root: string): string[] {
  const out: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name.startsWith(".")) continue
      const p = join(dir, name)
      const st = statSync(p)
      if (st.isDirectory()) walk(p)
      else if (name === "page.tsx") out.push(relative(root, p).split(sep).join("/"))
    }
  }
  if (existsSync(join(root, "app"))) walk(join(root, "app"))
  return out.sort()
}

/** PURE — app/(group)/x/[id]/page.tsx → /x/[id]. Route groups vanish; a parallel slot (@x) vanishes too. */
export function routeOf(file: string): string {
  const segs = file.replace(/^app\//, "").replace(/(^|\/)page\.tsx$/, "").split("/").filter(Boolean)
  const kept = segs.filter((s) => !/^\(.*\)$/.test(s) && !s.startsWith("@"))
  return "/" + kept.join("/")
}

/** PURE — does a concrete path (a plan's, query dropped) land on this route pattern? */
export function routeMatches(route: string, path: string): boolean {
  const r = route.split("/").filter(Boolean)
  const p = path.split("?")[0].split("#")[0].split("/").filter(Boolean)
  for (let i = 0; i < r.length; i++) {
    if (/^\[\[?\.\.\./.test(r[i])) return p.length >= i + (r[i].startsWith("[[") ? 0 : 1)
    if (i >= p.length) return false
    if (/^\[.*\]$/.test(r[i])) continue
    if (r[i] !== p[i]) return false
  }
  return r.length === p.length
}

// ─── States and gates, from comment-stripped source ────────────────────────────────────────────────────────────────────

const read = (root: string, rel: string) => { try { return stripComments(readFileSync(join(root, rel), "utf8")) } catch { return "" } }

/** The page plus its colocated non-page modules (components that live in the same folder). */
function pageAndColocated(root: string, file: string): string {
  const dir = dirname(file)
  let src = read(root, file)
  try {
    for (const n of readdirSync(join(root, dir))) {
      if (n === "page.tsx" || !/\.(tsx|ts)$/.test(n) || /^(layout|error|loading|not-found)\./.test(n)) continue
      src += "\n" + read(root, `${dir}/${n}`)
    }
  } catch { /* none */ }
  return src
}

/** The segment folders from app/ down to the page's folder (for layouts and error boundaries). */
function ancestry(file: string): string[] {
  const parts = dirname(file).split("/")
  const out: string[] = []
  for (let i = 1; i <= parts.length; i++) out.push(parts.slice(0, i).join("/"))
  return out
}

export interface Evidence { yes: boolean; why: string }

/** Exported for the positive controls that hold each recognizer to the gate it names (scripts/wave159-qa-guard.ts). */
export const SIGNAL = {
  platformGate: /\b(requirePlatformStaff|requireSuperadmin|requirePlatform\w*|isPlatformSuperadminIdentity|isPlatformStaffRole)\b/,
  tenantGate: /\b(isAdminOrBroker|TENANT_ADMIN_USER_TYPES|isTenantCommerceAdmin\w*|BROKERAGE_FINANCE_ADMIN_USER_TYPES|requireTenantAdmin\w*|requireBrokerAdmin\w*)\b/,
  // THE DECISION-SEAT GATE (wave 159 round QZ, lane QA — the coordinator: /mobile/approvals read "redirect"): a page that admits
  // only the seats a kind of decision names (lib/kernel/approval-authority.ts DECISION_DOMAINS.<domain>.seats / .protectedSeats)
  // and refuses everyone else. A bare mention of the domain table (its label, its door) is not a gate.
  decisionSeatGate: /\bDECISION_DOMAINS\.\w+\.(?:seats|protectedSeats)\.has\(/,
  gateNotice: /\bRoleGateNotice\b/,
  redirect: /\bredirect\(\s*["'`/]/,
  notFound: /\bnotFound\(\s*\)/,
  sessionRead: /\b(auth\.getUser|getUser\(|requireUser|requireAuth|getSessionUser|resolveUserRole)\b/,
  emptyState: /kind[=:]\s*["{]?\s*["']empty["']|\bEmptyState\b|\bSurfaceState\b|["'`>][^"'`<]{0,60}\b([Nn]o|[Nn]othing|none)\b[^"'`<]{0,60}\b(yet|here|found|to show|waiting|recorded)\b/,
  errorState: /kind[=:]\s*["{]?\s*["']error["']|\bcould not (be )?(load|read)|\bcouldn['’]t load|\bfailed to load|\bsomething went wrong|\berror\s*(\?|&&)|if\s*\(\s*\w*[eE]rr\w*\s*\)/i,
}

/** The route as a concrete path the proxy can classify (each dynamic segment replaced by a sample id). */
function samplePath(route: string): string {
  return route.replace(/\[\[?\.\.\.[^\]]+\]\]?/g, "x").replace(/\[[^\]]+\]/g, "00000000-0000-4000-8000-000000000001")
}

export interface ManifestRow {
  file: string
  route: string
  family: string
  dynamic: boolean
  roles: string[]
  states: { loaded: Evidence; empty: Evidence; error: Evidence; denied: Evidence }
  capture: { status: "planned" | "capturable" | "redirect" | "needs a fixture id"; plans: string[] }
}

export interface ManifestInputs {
  /** NAVIGATION_BY_ROLE (role → its menu config); items carry href and may nest children / sections. */
  nav: Record<string, unknown>
  /** PagePlan id + path, from ./pages.ts. */
  plans: ReadonlyArray<{ id: string; path: string }>
  /** app/constants/auth.ts classifyProxyPath, when available. */
  classify?: (pathname: string) => string
}

const SEAT_WORDS: Readonly<Record<string, string>> = {
  agent: "agent", broker: "broker", isa: "ISA", admin: "brokerage admin", vendor: "vendor", contact: "contact (portal)",
  compliance_officer: "compliance officer", tc: "transaction coordinator", lender: "lender (vendor)", title_agent: "title agent (vendor)",
  superadmin: "platform staff", team_lead: "team lead",
}

function menuHrefs(nav: unknown): string[] {
  const out: string[] = []
  const walk = (v: unknown) => {
    if (Array.isArray(v)) { for (const x of v) walk(x); return }
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>
      if (typeof o.href === "string") out.push(o.href.split("?")[0].split("#")[0])
      for (const [k, x] of Object.entries(o)) if (k !== "icon") walk(x)
    }
  }
  walk(nav)
  return out
}

/** PURE over its inputs — the seats whose own menu reaches this route (the route itself, or a section above it). */
export function seatsReaching(route: string, nav: Record<string, unknown>): string[] {
  const out: string[] = []
  for (const [role, cfg] of Object.entries(nav)) {
    const hrefs = menuHrefs(cfg)
    const hit = hrefs.some((h) => {
      if (!h || h === "/" || h === "/dashboard") return routeMatches(route, h) || route === h
      return routeMatches(route, h) || route === h || (route.startsWith(h + "/") && h.split("/").filter(Boolean).length >= 2)
    })
    if (hit) out.push(SEAT_WORDS[role] ?? role)
  }
  return [...new Set(out)].sort()
}

export function buildRouteManifest(root: string, inputs: ManifestInputs): ManifestRow[] {
  const rows: ManifestRow[] = []
  for (const file of listPageFiles(root)) {
    const route = routeOf(file)
    const src = pageAndColocated(root, file)
    const up = ancestry(file)
    const layouts = up.map((d) => read(root, `${d}/layout.tsx`)).join("\n")
    const boundary = up.slice().reverse().find((d) => existsSync(join(root, d, "error.tsx")))
    const all = src + "\n" + layouts
    const roles = seatsReaching(route, inputs.nav)
    if (SIGNAL.platformGate.test(all) && !roles.includes("platform staff")) roles.push("platform staff")
    const publicPath = inputs.classify ? inputs.classify(samplePath(route)) === "public" : false
    if (publicPath) roles.push("public (no sign-in)")
    const redirectOnly = SIGNAL.redirect.test(src) && !/return\s*\(?\s*</.test(src) && !/<[A-Z][A-Za-z]*[\s/>]/.test(src)
    const denied: Evidence = SIGNAL.gateNotice.test(src) ? { yes: true, why: "RoleGateNotice" }
      : SIGNAL.platformGate.test(all) ? { yes: true, why: "platform gate" }
      : SIGNAL.tenantGate.test(all) ? { yes: true, why: "tenant-admin gate" }
      : SIGNAL.decisionSeatGate.test(all) ? { yes: true, why: "decision-seat gate" }
      : SIGNAL.notFound.test(src) ? { yes: true, why: "notFound()" }
      : SIGNAL.redirect.test(all) ? { yes: true, why: "redirect" }
      : publicPath ? { yes: false, why: "public — no gate" }
      : { yes: false, why: "no gate found in the page or its layouts" }
    const empty: Evidence = SIGNAL.emptyState.test(src) ? { yes: true, why: /SurfaceState|kind[=:]/.test(src) ? "shared empty state" : "empty-state copy" } : { yes: false, why: "no empty branch found" }
    // An error state is the page SAYING what failed. The boundary above it (app/error.tsx at the least) catches a throw for
    // every page, so it is named but not counted: "boundary only" means a refused read may render as an empty page.
    const boundaryAt = boundary ? `${boundary.replace(/^app/, "") || ""}/error.tsx` : null
    const error: Evidence = SIGNAL.errorState.test(src) ? { yes: true, why: `in-page${boundaryAt ? ` (boundary ${boundaryAt})` : ""}` }
      : { yes: false, why: boundaryAt ? `boundary only (${boundaryAt})` : "no error branch or boundary" }
    const loaded: Evidence = /export\s+default\b/.test(read(root, file)) ? { yes: true, why: "default export" } : { yes: false, why: "no default export" }
    const plans = inputs.plans.filter((p) => routeMatches(route, p.path)).map((p) => p.id)
    const dynamic = /\[/.test(route)
    const status: ManifestRow["capture"]["status"] = plans.length ? "planned" : redirectOnly ? "redirect" : dynamic ? "needs a fixture id" : "capturable"
    rows.push({ file, route, family: familyOf(route), dynamic, roles: roles.sort(), states: { loaded, empty, error, denied }, capture: { status, plans } })
  }
  return rows.sort((a, b) => (a.route < b.route ? -1 : a.route > b.route ? 1 : a.file < b.file ? -1 : 1))
}

// ─── The doc ────────────────────────────────────────────────────────────────────────────────────────────────────────────

const yn = (e: Evidence) => (e.yes ? `yes — ${e.why}` : `**no** — ${e.why}`)

export function renderManifestDoc(rows: ManifestRow[], plans: ReadonlyArray<{ id: string; path: string; persona?: string | null }>): string {
  const L: string[] = []
  const w = (s = "") => L.push(s)
  const families = [...new Set(FAMILY_RULES.map(([f]) => f).concat(rows.some((r) => r.family === UNASSIGNED) ? [UNASSIGNED] : []))]
  const count = (f: (r: ManifestRow) => boolean) => rows.filter(f).length
  w("# Wave 159 — the route manifest (every page in the app)")
  w()
  w("> GENERATED by `scripts/preview/route-manifest.ts --write` from the tree — never hand-edited. `npx tsx scripts/preview/route-manifest.ts` (and `npm run test:wave159-qu0`) fails when this file and the tree disagree, when a route has no family, when a family has no capture plan, or when a must-capture screen is unplanned.")
  w()
  w(`**${rows.length} pages** (every \`app/**/page.tsx\`) in **${families.filter((f) => rows.some((r) => r.family === f)).length} families**. Capture: ${count((r) => r.capture.status === "planned")} planned in \`scripts/preview/pages.ts\` · ${count((r) => r.capture.status === "capturable")} capturable without a fixture id but not yet planned · ${count((r) => r.capture.status === "needs a fixture id")} dynamic routes that need a fixture id · ${count((r) => r.capture.status === "redirect")} redirects (captured as their target). States found in source: empty ${count((r) => r.states.empty.yes)}/${rows.length} · error ${count((r) => r.states.error.yes)}/${rows.length} · denied ${count((r) => r.states.denied.yes)}/${rows.length}. Unassigned routes: ${count((r) => r.family === UNASSIGNED)}.`)
  w()
  w("**How each column is derived — and what it cannot see.** *Roles*: the seats whose own menu (`app/config/navigation-config.ts` NAVIGATION_BY_ROLE) links the route or a section above it, plus platform staff where a platform gate runs, plus public where the proxy (`classifyProxyPath`) serves it without a session — a page reached only by an in-page link shows no seat. *States*: source signals read from the page, its colocated files and the layouts / error boundaries above it with comments stripped (`scripts/strip-comments.ts`); \"yes\" means the page carries that branch, not that a capture saw it — a branch inside an imported component outside the folder is not seen. *Widths*: every planned capture runs at 390 and 1440, plans marked `extraWidths` also at 360, 768 and 1280, and a plan that names its own `widths` only at those — the Design Studio editor's two conflict plans at 1024 and 1440, because the editor edits only from 1024 px (`scripts/preview/pages.ts` `widthsFor`, `scripts/preview/capture.ts`). *Data*: the planned persona's fixture tenant (Larkhaven Realty Group); `emptyPersona` adds the empty tenant; `errorTables` adds a capture with those reads refused (42501).")
  w()
  w("## Families")
  w()
  w("| family | pages | planned | capturable, unplanned | need a fixture id | redirects | empty | error | denied | plans |")
  w("|---|---:|---:|---:|---:|---:|---:|---:|---:|---|")
  for (const f of families) {
    const fr = rows.filter((r) => r.family === f)
    if (!fr.length) continue
    const ids = [...new Set(fr.flatMap((r) => r.capture.plans))]
    w(`| ${f} | ${fr.length} | ${fr.filter((r) => r.capture.status === "planned").length} | ${fr.filter((r) => r.capture.status === "capturable").length} | ${fr.filter((r) => r.capture.status === "needs a fixture id").length} | ${fr.filter((r) => r.capture.status === "redirect").length} | ${fr.filter((r) => r.states.empty.yes).length} | ${fr.filter((r) => r.states.error.yes).length} | ${fr.filter((r) => r.states.denied.yes).length} | ${ids.length ? ids.map((i) => `\`${i}\``).join(" ") : "**none**"} |`)
  }
  w()
  w("## Must-capture screens")
  w()
  w("| route | plans |")
  w("|---|---|")
  for (const m of MUST_CAPTURE) {
    const ids = plans.filter((p) => routeMatches(m, p.path)).map((p) => `\`${p.id}\` (${p.persona ?? "signed out"})`)
    w(`| \`${m}\` | ${ids.length ? ids.join(" · ") : "**not planned**"} |`)
  }
  w()
  for (const f of families) {
    const fr = rows.filter((r) => r.family === f)
    if (!fr.length) continue
    w(`## ${f} (${fr.length})`)
    w()
    w("| route | seats that reach it | empty | error | denied | capture |")
    w("|---|---|---|---|---|---|")
    for (const r of fr) {
      const cap = r.capture.status === "planned" ? `planned: ${r.capture.plans.map((i) => `\`${i}\``).join(" ")}` : r.capture.status
      w(`| \`${r.route}\` | ${r.roles.length ? r.roles.join(", ") : "none in a menu (linked from inside a page)"} | ${yn(r.states.empty)} | ${yn(r.states.error)} | ${yn(r.states.denied)} | ${cap} |`)
    }
    w()
  }
  return L.join("\n") + "\n"
}

// ─── The check ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ManifestVerdict { ok: boolean; problems: string[]; rows: ManifestRow[]; doc: string }

export function checkManifest(root: string, inputs: ManifestInputs & { plans: ReadonlyArray<{ id: string; path: string; persona?: string | null }> }, docText: string | null): ManifestVerdict {
  const rows = buildRouteManifest(root, inputs)
  const doc = renderManifestDoc(rows, inputs.plans)
  const problems: string[] = []
  const files = listPageFiles(root)
  if (rows.length !== files.length) problems.push(`manifest has ${rows.length} rows for ${files.length} page files`)
  const seen = new Set<string>()
  for (const r of rows) { if (seen.has(r.file)) problems.push(`duplicate row ${r.file}`); seen.add(r.file) }
  for (const f of files) if (!seen.has(f)) problems.push(`page not in the manifest: ${f}`)
  for (const r of rows) if (r.family === UNASSIGNED) problems.push(`no family for ${r.route} (${r.file}) — add it to FAMILY_RULES`)
  for (const [f] of FAMILY_RULES) if (rows.some((r) => r.family === f) && !rows.some((r) => r.family === f && r.capture.status === "planned")) problems.push(`family "${f}" has no capture plan in scripts/preview/pages.ts`)
  for (const m of MUST_CAPTURE) {
    if (!rows.some((r) => r.route === m)) problems.push(`must-capture route ${m} is not a page in this tree`)
    else if (!inputs.plans.some((p) => routeMatches(m, p.path))) problems.push(`must-capture route ${m} has no plan in scripts/preview/pages.ts`)
  }
  if (docText === null) problems.push(`${MANIFEST_DOC} is absent — run with --write`)
  else if (docText !== doc) {
    const a = docText.split("\n"), b = doc.split("\n")
    const i = a.findIndex((l, k) => l !== b[k])
    problems.push(`${MANIFEST_DOC} disagrees with the tree (first difference at line ${i + 1}: committed "${(a[i] ?? "").slice(0, 120)}" vs built "${(b[i] ?? "").slice(0, 120)}") — run with --write`)
  }
  return { ok: problems.length === 0, problems, rows, doc }
}

// ─── CLI ────────────────────────────────────────────────────────────────────────────────────────────────────────────────

if (process.argv[1] && /route-manifest\.ts$/.test(process.argv[1])) {
  void (async () => {
    const root = process.cwd()
    const { NAVIGATION_BY_ROLE } = await import("../../app/config/navigation-config")
    const { classifyProxyPath } = await import("../../app/constants/auth")
    const { PAGES } = await import("./pages")
    const inputs = { nav: NAVIGATION_BY_ROLE as unknown as Record<string, unknown>, plans: PAGES, classify: classifyProxyPath }
    const docPath = join(root, MANIFEST_DOC)
    if (process.argv.includes("--write")) {
      const rows = buildRouteManifest(root, inputs)
      writeFileSync(docPath, renderManifestDoc(rows, PAGES))
      console.log(`wrote ${MANIFEST_DOC}: ${rows.length} pages`)
    }
    const v = checkManifest(root, inputs, existsSync(docPath) ? readFileSync(docPath, "utf8") : null)
    for (const p of v.problems) console.log(`PROBLEM ${p}`)
    console.log(`${v.rows.length} pages · ${new Set(v.rows.map((r) => r.family)).size} families · ${v.rows.filter((r) => r.capture.status === "planned").length} planned`)
    console.log(v.ok ? "ROUTE_MANIFEST_OK" : "ROUTE_MANIFEST_FAIL")
    process.exit(v.ok ? 0 : 1)
  })()
}
