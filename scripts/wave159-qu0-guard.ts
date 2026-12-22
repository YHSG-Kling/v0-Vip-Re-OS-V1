#!/usr/bin/env tsx
/**
 * scripts/wave159-qu0-guard.ts (npm run test:wave159-qu0) — WAVE 159 · ROUND QZ · LANE QU0 · gate QZ01.
 *
 * WHAT IT PROVES, by driving the product's own modules (never a copy of them):
 *   A. THE ROUTE MANIFEST — scripts/preview/route-manifest.ts builds one row per app/**\/page.tsx; the committed doc
 *      (docs/operations/WAVE159-ROUTE-MANIFEST.md) equals a fresh build; no route lacks a family; every family has a capture
 *      plan in scripts/preview/pages.ts; every must-capture screen (tenant directory and drill-down, users, billing ×3,
 *      website, telephone, videos/create, campaigns/ads, Twin Studio) is planned. POSITIVE CONTROL: a synthetic tree in the
 *      OS temp directory with one extra page and one unclassifiable route is REFUSED by the same check.
 *   B. THE HARNESS — the fixture backend's error state (/__preview/fail → 403 · 42501, cleared by reset; control: an
 *      unrefused table still answers 200), the capture driver's "error" variant, and the new seats (platform administrator,
 *      vendor / lender / title) seeded inside the live CHECK vocabularies.
 *   C. THE SHARED-SHELL DEFECTS the round-Z review named, each through the real function or component:
 *      C1 the "Showing:" line prints names, never a UUID (plainScopeBasis; control: the raw basis carries one);
 *      C2 a team lead pinned to an office is scoped to their TEAM, an office admin pinned to one is still scoped to it
 *         (resolveHierarchyScope); describeScope then reads "My team";
 *      C3 the tenant setup checklist is the principal's alone (seesTenantSetupChecklist) and the Command Center wires it;
 *      C4 the next best action names the manager who DRAFTED the work — the same label the decision card prints
 *         (humanInterventionItems → ExceptionsFirstPanel and DecisionRail rendered; control: an item with no draft names
 *         its category's owner);
 *      C5 the export verdict waits on the print check's blockers (already closed after capture — P8m; re-asserted);
 *      C6 a floating launcher steps out while a modal is open (globals.css rule compiled by the installed Tailwind; every
 *         launcher carries the marker);
 *      C7 an avatar never renders as an empty circle (stock placeholders are not photos; an empty fallback draws a glyph);
 *      C8 blank areas: the top-bar title keeps its room, eight identical "not shown" sentences become one, the decision
 *         rail stays in view, the trust card sits in the gutter, the footer and the launcher clearance follow the page's
 *         real end (they sat at main's first-screen height, across a long page's cards).
 *
 * Red at base:  W159QU0_ROOT=<the round-QZ base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-qu0-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-qu0-guard.ts
 * Last lines:   N passed, M failed · WAVE159_QU0_PASS | WAVE159_QU0_FAIL · BLIND SPOTS
 * Writes only under os.tmpdir() — never inside the repository.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, dirname } from "node:path"
import { tmpdir } from "node:os"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159QU0_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))
/** comments AND string contents blanked — for scans that look for code tokens only. */
const tokens = (f: string) => blankStrings(stripComments(raw(f)))

// ── seams: the modules load from ROOT; Next-only specifiers and server actions are stubbed (nothing is called) ─────────────
const G = globalThis as any
G.__QU0 = { React: null as any }
const S = "globalThis.__QU0"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/admin/command-center'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }",
  // The Radix avatar primitive, as a plain stand-in: Radix renders its Image only after the browser has loaded the picture,
  // so under react-dom/server every avatar looks the same. With this stand-in the image is drawn whenever the SHARED wrapper
  // (app/components/ui/avatar.tsx) hands it one — which is exactly the decision C7 judges. Fallback is always drawn.
  "@radix-ui/react-avatar": `const R = () => ${S}.React; export function Root(p) { const { asChild, ...rest } = p; return R().createElement('span', rest) }; export function Image(p) { return R().createElement('img', p) }; export function Fallback(p) { const { delayMs, asChild, ...rest } = p; return R().createElement('span', rest) }; export const Avatar = Root, AvatarImage = Image, AvatarFallback = Fallback`,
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
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim()

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__QU0.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }

  // ═══ A. THE ROUTE MANIFEST ═══════════════════════════════════════════════════════════════════════════════════════════
  section("A · QZ01 the route manifest: every page, its family, seats, states and capture — and the tree agree")
  const RM = await load("scripts/preview/route-manifest.ts")
  const NAV = await load("app/config/navigation-config.ts")
  const AUTH = await load("app/constants/auth.ts")
  const PG = await load("scripts/preview/pages.ts")
  const plans: Array<{ id: string; path: string; persona?: string | null; errorTables?: readonly string[]; state?: string }> = Array.isArray(PG.PAGES) ? PG.PAGES : []
  if (fn(RM, "checkManifest") && NAV.NAVIGATION_BY_ROLE) {
    const inputs = { nav: NAV.NAVIGATION_BY_ROLE, plans, classify: fn(AUTH, "classifyProxyPath") ?? undefined }
    const docPath = join(ROOT, RM.MANIFEST_DOC)
    const v = RM.checkManifest(ROOT, inputs, existsSync(docPath) ? readFileSync(docPath, "utf8") : null)
    const files: string[] = RM.listPageFiles(ROOT)
    check(`QZ01 POSITIVE the manifest has one row for each of the ${files.length} app/**/page.tsx files, and the committed doc equals a fresh build`, v.ok && v.rows.length === files.length && files.length >= 500, v.problems.slice(0, 4))
    const fams = new Set<string>(v.rows.map((r: any) => r.family))
    check(`QZ01 POSITIVE every route has a family (${fams.size} families; Unassigned ${v.rows.filter((r: any) => r.family === RM.UNASSIGNED).length})`, !fams.has(RM.UNASSIGNED) && fams.size >= 20)
    const planless = [...fams].filter((f) => !v.rows.some((r: any) => r.family === f && r.capture.status === "planned"))
    check("QZ01 POSITIVE every family has at least one capture plan in scripts/preview/pages.ts", planless.length === 0, planless)
    const unplanned = (RM.MUST_CAPTURE as string[]).filter((m) => !plans.some((p) => RM.routeMatches(m, p.path)))
    check(`QZ01 POSITIVE every must-capture screen is planned (${(RM.MUST_CAPTURE as string[]).length}: tenant directory and drill-down, users, billing ×3, website, telephone, videos/create, campaigns/ads, Twin Studio, Command Center)`, unplanned.length === 0, unplanned)
    const personas = new Set(plans.map((p) => p.persona).filter(Boolean))
    check("QZ01 POSITIVE the plans cover platform administration, the vendor / lender / title seats, a denied seat and a refused-read (error) capture",
      ["platformAdmin", "vendor", "lender", "titleAgent"].every((k) => personas.has(k)) && plans.some((p) => p.state === "denied") && plans.some((p) => (p.errorTables?.length ?? 0) > 0))
    // POSITIVE CONTROL — the same check REFUSES a tree that drifted: a page missing from the doc, a route no family claims.
    const tmp = mkdtempSync(join(tmpdir(), "w159-qu0-manifest-"))
    try {
      for (const f of ["app/dashboard/agent/page.tsx", "app/zz-unclassified-qu0/page.tsx"]) { mkdirSync(join(tmp, dirname(f)), { recursive: true }); writeFileSync(join(tmp, f), "export default function P() { return null }\n") }
      const docOfOne = RM.renderManifestDoc(RM.buildRouteManifest(tmp, { ...inputs, classify: undefined }).slice(0, 1), plans)
      const bad = RM.checkManifest(tmp, { ...inputs, classify: undefined }, docOfOne)
      check("QZ01 NEGATIVE POSITIVE CONTROL: a tree with a page the doc does not list and a route no family claims is refused (doc disagrees · no family · must-capture absent)",
        !bad.ok && bad.problems.some((p: string) => /disagrees/.test(p)) && bad.problems.some((p: string) => /no family for \/zz-unclassified-qu0/.test(p)) && bad.problems.some((p: string) => /must-capture route/.test(p)), bad.problems.slice(0, 4))
    } finally { rmSync(tmp, { recursive: true, force: true }) }
    check("QZ01 POSITIVE the manifest reads source with comments stripped (scripts/strip-comments.ts), never a hand-rolled stripper", /from "\.\.\/strip-comments"/.test(raw("scripts/preview/route-manifest.ts")) && !/replace\(\/\\\/\\\*/.test(code("scripts/preview/route-manifest.ts")))
  } else {
    for (const n of ["manifest == tree", "families", "family plans", "must-capture", "seats", "control"]) check(`QZ01 POSITIVE route manifest — ${n}`, false, absent(`scripts/preview/route-manifest.ts: ${RM.__err ?? NAV.__err ?? "checkManifest absent"}`))
  }

  // ═══ B. THE HARNESS ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · QZ01 the harness: an error state from the running fixture backend, the error variant, the new seats")
  const FS = await load("scripts/preview/fixture-server.ts")
  const SESS = await load("scripts/preview/session.ts")
  if (fn(FS, "createFixtureServer") && SESS.STUB_SERVICE_KEY) {
    const { server } = FS.createFixtureServer({ port: 0 })
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()))
    const port = (server.address() as any).port
    const get = async (p: string) => { const res = await fetch(`http://127.0.0.1:${port}${p}`, { headers: { apikey: SESS.STUB_SERVICE_KEY, authorization: `Bearer ${SESS.STUB_SERVICE_KEY}` } }); return { status: res.status, body: await res.json().catch(() => null) } }
    try {
      const before = await get("/rest/v1/contacts?select=id&limit=1")
      const armed = await get("/__preview/fail?tables=contacts")
      const refused = await get("/rest/v1/contacts?select=id&limit=1")
      const other = await get("/rest/v1/listings?select=id&limit=1")
      await get("/__preview/reset")
      const after = await get("/rest/v1/contacts?select=id&limit=1")
      check("QZ01 POSITIVE /__preview/fail refuses a table's reads the way PostgREST does (403 · 42501 · permission denied)", armed.status === 200 && refused.status === 403 && refused.body?.code === "42501" && /permission denied/.test(String(refused.body?.message)), refused)
      check("QZ01 NEGATIVE POSITIVE CONTROL: an unrefused table still answers 200 with rows, and /__preview/reset clears the refusal", before.status === 200 && other.status === 200 && Array.isArray(other.body) && after.status === 200 && Array.isArray(after.body) && after.body.length > 0, { before: before.status, other: other.status, after: after.status })
    } finally { server.close() }
  } else check("QZ01 POSITIVE the fixture backend serves an error state", false, absent(`fixture-server: ${FS.__err ?? "createFixtureServer absent"}`))
  const capSrc = code("scripts/preview/capture.ts")
  check("QZ01 POSITIVE the capture driver shoots an \"error\" variant for a plan with errorTables (after arming /__preview/fail)", /variant === "error" && plan\.errorTables/.test(capSrc) && /\/__preview\/fail\?tables=/.test(capSrc) && /"--error"/.test(capSrc))
  const FX = await load("scripts/preview/fixtures.ts")
  const VOC = await load("scripts/check-vocabularies.ts")
  if (fn(FX, "buildFixtures") && FX.PERSONAS) {
    const db = FX.buildFixtures()
    const P = FX.PERSONAS
    const seat = (k: string) => P[k] && (db.users ?? []).find((u: any) => u.id === P[k].userId)
    const vendorOf = (k: string) => { const ura = (db.user_role_assignments ?? []).find((r: any) => r.user_id === P[k]?.userId); return (db.vendors ?? []).find((v: any) => v.id === ura?.vendor_id) }
    check("QZ01 POSITIVE the platform administrator is staff by platform_role 'superadmin' (no tenant), never by user_type",
      seat("platformAdmin")?.platform_role === "superadmin" && seat("platformAdmin")?.brokerage_id === null && seat("platformAdmin")?.user_type !== "superadmin")
    check("QZ01 POSITIVE the lender and the title agent are 'vendor' seats whose VENDOR carries the category (CLAUDE.md §4)",
      seat("lender")?.user_type === "vendor" && vendorOf("lender")?.category === "lender" && seat("titleAgent")?.user_type === "vendor" && vendorOf("titleAgent")?.category === "title" && vendorOf("vendor")?.category === "photographer")
    const cv = VOC.CHECK_VOCABULARIES ?? VOC.CHECK_VOCABULARY ?? VOC.default ?? null
    const allowed = (t: string, c: string) => (cv?.[t]?.[c] as string[] | undefined)
    const bad: string[] = []
    for (const k of ["platformAdmin", "vendor", "lender", "titleAgent"]) {
      const u = seat(k)
      if (allowed("users", "user_type") && !allowed("users", "user_type")!.includes(u?.user_type)) bad.push(`${k}.user_type=${u?.user_type}`)
      if (u?.platform_role && allowed("users", "platform_role") && !allowed("users", "platform_role")!.includes(u.platform_role)) bad.push(`${k}.platform_role`)
    }
    for (const v of db.vendors ?? []) for (const c of ["category", "status", "access_level"]) if (allowed("vendors", c) && !allowed("vendors", c)!.includes(v[c])) bad.push(`vendors.${c}=${v[c]}`)
    check("QZ01 POSITIVE the new seats and vendors sit inside the live CHECK vocabularies (scripts/check-vocabularies.ts)", !!allowed("users", "user_type") && !!allowed("vendors", "category") && bad.length === 0, bad.length ? bad : (cv ? "ok" : "vocabulary export not found"))
  } else check("QZ01 POSITIVE the fixture seeds the new seats", false, absent(`fixtures: ${FX.__err}`))

  // ═══ C. THE SHARED-SHELL DEFECTS ════════════════════════════════════════════════════════════════════════════════════
  section("C1 · QZ01 the \"Showing:\" line prints names, never an id")
  const PL = await load("app/components/layout/plain-label.ts")
  const OFFICE = "0000c101-0000-4000-8000-000000000001", TEAM = "0000c201-0000-4000-8000-000000000001"
  const basis = [`office admin pinned to ${OFFICE}`, `leads team ${TEAM}`, `team leadership grant ${TEAM}`, "single-office tenant admin (CLAUDE.md §4 roster)"]
  check("QZ01 NEGATIVE POSITIVE CONTROL: the hierarchy's raw basis carries UUIDs (what the screen printed before)", basis.some((b) => UUID.test(b)))
  if (fn(PL, "plainScopeBasis")) {
    const named = PL.plainScopeBasis(basis, { [OFFICE]: "Harbor Office", [TEAM]: "Coastline Collective" }) as string[]
    const nameless = PL.plainScopeBasis(basis, {}) as string[]
    const odd = PL.plainScopeBasis([`some future basis naming ${OFFICE} twice ${TEAM}`], {}) as string[]
    check("QZ01 NEGATIVE no UUID survives plainScopeBasis — with names, without names, or in a line it has no words for", ![...named, ...nameless, ...odd].some((l) => UUID.test(l)), { named, nameless, odd })
    check("QZ01 POSITIVE the basis reads in names: \"office admin at Harbor Office\", \"leads Coastline Collective\" — and the rulebook parenthesis is gone",
      named.includes("office admin at Harbor Office") && named.includes("leads Coastline Collective") && named.includes("team leadership of Coastline Collective") && !named.some((l) => /CLAUDE\.md/.test(l)) && nameless.includes("office admin at an office"), named)
  } else for (const n of ["no UUID", "names"]) check(`QZ01 NEGATIVE Showing line — ${n}`, false, absent("plainScopeBasis"))
  const ccPage = tokens("app/dashboard/admin/command-center/page.tsx")
  const ccPageCode = code("app/dashboard/admin/command-center/page.tsx")
  check("QZ01 NEGATIVE the Command Center's Showing line no longer joins the raw basis (POSITIVE CONTROL: the finder sees the raw join in a specimen)",
    /baseScope\.basis\.slice\(0, 2\)\.join/.test("{baseScope.basis.slice(0, 2).join(\"; \")}") && !/baseScope\.basis\.slice\(0, 2\)\.join/.test(ccPage) && /plainScopeBasis\(baseScope\?\.basis, scopeNames\)/.test(ccPage))

  section("C2 · QZ01 a team lead is scoped to their team, never labelled \"This location\"")
  const RO = await load("lib/kernel/resolve-user-office.ts")
  const ES = await load("lib/kernel/egress-scope.ts")
  if (fn(RO, "resolveHierarchyScope") && fn(ES, "describeScope")) {
    const facts = (userType: string, extra: Record<string, unknown> = {}) => ({ userId: "u-1", userType, ownerOfRecordUserId: null, tier: "multi_location", officeIds: [OFFICE, "0000c102-0000-4000-8000-000000000002"], pinnedLocationId: OFFICE, memberships: [], ledTeamIds: [], managedOfficeIds: [], teamOffice: { [TEAM]: OFFICE, "0000c202-0000-4000-8000-000000000002": "0000c102-0000-4000-8000-000000000002" }, ...extra })
    const lead = RO.resolveHierarchyScope(facts("team_lead", { ledTeamIds: [TEAM] }))
    const leadNoTeam = RO.resolveHierarchyScope(facts("team_lead"))
    const officeAdmin = RO.resolveHierarchyScope(facts("broker"))
    check("QZ01 POSITIVE a team lead pinned to an office (users.location_id) who leads a team is scoped to that TEAM — not the office", lead.kind === "teams" && lead.locationIds.length === 0 && lead.teamIds.length === 1 && lead.teamIds[0] === TEAM, lead)
    check("QZ01 NEGATIVE a team lead pinned to an office who leads no team is NOT widened to the office (fail closed: own work)", leadNoTeam.kind === "own" && leadNoTeam.locationIds.length === 0, leadNoTeam)
    check("QZ01 NEGATIVE POSITIVE CONTROL: an office admin (broker) pinned to the same office still gets exactly that office", officeAdmin.kind === "offices" && officeAdmin.locationIds.length === 1 && officeAdmin.locationIds[0] === OFFICE, officeAdmin)
    // ONE SCOPE VOCABULARY (CROSS-LANE 3, closed at integration): the panel speaks the header chip's words.
    const NC = await load("app/config/navigation-config.ts")
    const teamWords = ES.describeScope({ kind: "team", teamId: TEAM, teamIds: [TEAM] }), officeWords = ES.describeScope({ kind: "location", locationId: OFFICE, locationIds: [OFFICE] })
    check("QZ01 POSITIVE the label for a team scope is the header chip's team words, and an office scope reads the chip's office words — never the same label",
      teamWords === NC.navScopeChip({ kind: "teams", narrowed: true }, ["team_lead"])?.label && officeWords === NC.navScopeChip({ kind: "offices", narrowed: true, officeCount: 1 }, ["broker"])?.label && teamWords !== officeWords,
      { teamWords, officeWords })
    check("QZ01 POSITIVE the office pin is the roster minus team_lead BY NAMED SUBTRACTION (spread of TENANT_ADMIN_USER_TYPES), never a restated list",
      /const OFFICE_PIN_USER_TYPES: ReadonlySet<string> = new Set\(\[\.\.\.TENANT_ADMIN_USER_TYPES\]\.filter\(\(t\) => t !== "team_lead"\)\)/.test(code("lib/kernel/resolve-user-office.ts")) && /multi && OFFICE_PIN_USER_TYPES\.has\(/.test(code("lib/kernel/resolve-user-office.ts")))
  } else for (const n of ["team", "no team", "office control", "chip", "subtraction"]) check(`QZ01 POSITIVE team-lead scope — ${n}`, false, absent("resolveHierarchyScope"))

  section("C3 · QZ01 the tenant setup checklist (and the quarterly review) is the tenant principal's alone")
  const CS = await load("lib/onboarding/critical-setup.ts")
  if (fn(CS, "seesTenantSetupChecklist")) {
    const sees = (userType: string, scopeKind: string | null, isPlatform = false) => CS.seesTenantSetupChecklist({ userType, scopeKind, isPlatform })
    check("QZ01 POSITIVE the owner and a single-office broker admin viewing the whole brokerage see it", sees("broker_owner", "brokerage") && sees("broker_admin", "brokerage") && sees("broker", "brokerage") && sees("admin", "brokerage"))
    check("QZ01 NEGATIVE an office broker (one office), a team lead, a compliance officer, an agent, platform staff and an unresolved scope never see it",
      !sees("broker", "location") && !sees("team_lead", "team") && !sees("team_lead", "brokerage") && !sees("compliance_officer", "brokerage") && !sees("agent", "agent") && !sees("broker_owner", "brokerage", true) && !sees("broker_owner", null))
    check("QZ01 POSITIVE the Command Center loads the setup facts and shows the quarterly review only for that principal (tenantPrincipalView)",
      /const tenantPrincipalView = seesTenantSetupChecklist\(\{ userType, scopeKind: baseScope\?\.kind \?\? null, isPlatform: isSuperadmin \}\)/.test(ccPageCode) && /if \(brokerageId && !isSuperadmin && tenantPrincipalView\)/.test(ccPageCode) && /\{qbr\?\.ok && tenantPrincipalView && \(/.test(ccPageCode))
  } else for (const n of ["owner sees", "others do not", "wired"]) check(`QZ01 POSITIVE setup checklist audience — ${n}`, false, absent("seesTenantSetupChecklist"))

  section("C4 · QZ01 the next best action names the manager who drafted the work — the decision card's manager")
  const EXC = await load("lib/kernel/exceptions-first.ts")
  const EF = await load("app/dashboard/admin/command-center/exceptions-first-panel.tsx")
  const CC = await load("app/dashboard/admin/command-center/command-center-client.tsx")
  const MR = await load("lib/kernel/manager-registry.ts")
  if (fn(EXC, "humanInterventionItems") && fn(EF, "ExceptionsFirstPanel") && MR.MANAGERS) {
    const NOW = new Date("2026-03-04T12:00:00Z")
    const action = (id: string, managerKey: string) => ({ id, brokerageId: "b-fake", status: "proposed", queue: "social", actionType: "publish_social_post", managerKey, managerLabel: MR.MANAGERS[managerKey].label, proposedAt: "2026-03-02T12:00:00Z", ageHours: 48, slaLevel: "breached", rationale: "Open house Sunday; posting two days ahead brought the most visitors last month.", actionInput: { platform: "instagram", caption: "Open house Sunday (fake)" }, compliance: { status: "clear", findings: [] }, managedAgentSessionId: null })
    const actions = [action("a1", "campaign_orchestrator"), action("a2", "campaign_orchestrator")]
    const items = EXC.humanInterventionItems([], actions, NOW) as any[]
    const sla = items.find((x) => x.key === "human_intervention:sla_breached")
    const owner = MR.MANAGERS[EXC.EXCEPTION_CATEGORIES.human_intervention.owner].label
    const drafter = MR.MANAGERS.campaign_orchestrator.label
    check("QZ01 POSITIVE the item built from drafted approvals carries the managers who drafted them", Array.isArray(sla?.managers) && sla.managers[0] === "campaign_orchestrator", sla?.managers)
    const view = (exceptions: any[]) => ({ headline: "", scope: "brokerage", activity: { status: "counted", total: 3, windowStart: "2026-03-03T12:00:00Z", windowEnd: "2026-03-04T12:00:00Z", windowSource: "default_24h", denominator: "governed actions", buckets: [], unbucketed: 0, blindSpots: [] }, exceptions, categories: [], handledAutomatically: { total: 3, buckets: [], unbucketed: 0 } })
    const nbaOf = (html: string) => (visible(html).match(/Assigned manager (.+?) Source/) ?? [])[1] ?? null
    const html = render(h(EF.ExceptionsFirstPanel, { view: view([{ ...sla, rank: 1 }]), shape: "multi_office_owner", scopeLabel: "Brokerage — all locations", now: NOW }))
    const nba = nbaOf(html)
    let card = ""
    if (fn(EF, "decisionRailFor") && fn(CC, "DecisionRail") && fn(CC, "DecisionQueueProvider")) {
      const rail = EF.decisionRailFor({ actions, userType: "broker_owner", isPlatform: false })
      card = visible(render(h(CC.DecisionQueueProvider, { initial: rail.actions, live: true }, h(CC.DecisionRail, { authority: rail.authority, heldSendTotals: null, autoHandled: null }))))
    }
    check(`QZ01 POSITIVE the next best action's "Assigned manager" is the drafter (${drafter}), the same label the decision card prints`, nba === drafter && card.includes(drafter), { nba, cardHasDrafter: card.includes(drafter), head: visible(html).slice(0, 200) })
    check(`QZ01 NEGATIVE the next best action no longer names the category owner (${owner}) over work another manager drafted`, nba !== owner)
    const noDraft = { ...sla, managers: undefined, rank: 1 }
    check(`QZ01 NEGATIVE POSITIVE CONTROL: an item with no draft behind it names its category's owner (${owner})`, nbaOf(render(h(EF.ExceptionsFirstPanel, { view: view([noDraft]), shape: "multi_office_owner", scopeLabel: "Brokerage — all locations", now: NOW }))) === owner)
  } else for (const n of ["managers carried", "NBA == card", "not owner", "control"]) check(`QZ01 POSITIVE NBA manager — ${n}`, false, absent(`${EXC.__err ?? EF.__err ?? "humanInterventionItems"}`))

  section("C5 · QZ01 the export verdict waits on the print check (closed after the round-Z capture — P8m; re-asserted here)")
  const ed = code("app/dashboard/marketing/studio/components/design-studio-editor.tsx")
  const DD = await load("lib/design-studio/design-document.ts")
  check("QZ01 POSITIVE one count decides both: the editor computes printBlockers from printQaBlockerCount and its export verdict reads it",
    typeof DD.printQaBlockerCount === "function" && /const printBlockers = useMemo\(\(\) => \(doc && brand \? printQaBlockerCount\(/.test(ed) && (ed.match(/printBlockers/g) ?? []).length >= 3, DD.__err)

  section("C6 · QZ01 a floating launcher steps out while a modal is open")
  const css = code("app/globals.css")
  const RULE = /body:has\(\[aria-modal="true"\]\) \[data-floating-launcher\][\s\S]{0,400}?display:\s*none !important/
  check("QZ01 NEGATIVE POSITIVE CONTROL: the rule finder recognises the rule in a specimen", RULE.test('body:has([aria-modal="true"]) [data-floating-launcher],\nx { display: none !important; }'))
  let compiled = ""
  try {
    const tw = await import("@tailwindcss/node")
    const c = await (tw as any).compile(readFileSync(join(ROOT, "app/globals.css"), "utf8"), { base: join(ROOT, "app"), onDependency: () => {} })
    compiled = c.build([])
  } catch (e) { compiled = `COMPILE FAILED ${String((e as Error).message).slice(0, 200)}` }
  check("QZ01 POSITIVE app/globals.css hides every [data-floating-launcher] while an aria-modal dialog or a dialog / sheet / drawer overlay is open — and the rule survives the Tailwind build",
    RULE.test(css) && /\[data-slot="dialog-overlay"\]/.test(css) && /:has\(\[aria-modal="?true"?\]\)/.test(compiled) && /data-floating-launcher/.test(compiled), compiled.slice(0, 120))
  const launchers = ["app/components/shared/internal-ai-assistant.tsx", "app/components/layout/floating-voice-fab.tsx", "app/components/features/portal/ai/PortalChatLauncher.tsx", "app/components/features/portal/ai/PortalAIAssistant.tsx", "app/components/features/onboarding/AISetupAssistant.tsx"]
  const unmarked = launchers.filter((f) => !/data-floating-launcher=""/.test(code(f)))
  check("QZ01 POSITIVE every floating launcher carries the marker (the assistant that covered the gallery card, the voice launcher, the portal chat launchers, the setup assistant)", unmarked.length === 0, unmarked)

  section("C7 · QZ01 an avatar is never an empty circle")
  const AV = await load("app/components/ui/avatar.tsx")
  if (fn(AV, "AvatarFallback") && fn(AV, "Avatar")) {
    const empty = render(h(AV.Avatar, null, h(AV.AvatarFallback, null)))
    const initials = render(h(AV.Avatar, null, h(AV.AvatarFallback, null, "HC")))
    check("QZ01 POSITIVE an empty fallback draws the person glyph; a fallback with initials shows them (and no glyph)", /data-slot="avatar-glyph"/.test(empty) && /HC/.test(initials) && !/avatar-glyph/.test(initials), { empty: empty.slice(0, 160) })
    // Through the real wrapper: does AvatarImage hand the primitive a picture? (the Radix stand-in draws whatever it is given)
    const drawn = (src: unknown) => /<img[^>]*data-slot="avatar-image"/.test(render(h(AV.Avatar, null, h(AV.AvatarImage, { src, alt: "" }), h(AV.AvatarFallback, null, "HC"))))
    const stock = ["/placeholder.svg", "/placeholder.svg?height=40&width=40", "/placeholder-user.jpg", "", "   ", undefined]
    check("QZ01 NEGATIVE a stock placeholder or an empty src is not a photo — AvatarImage draws nothing and the fallback shows (POSITIVE CONTROL: a real photo URL IS drawn)",
      stock.every((src) => !drawn(src)) && drawn("https://cdn.example.test/agents/jordan.jpg") && drawn("/api/documents/open?id=1"), stock.map((src) => `${JSON.stringify(src)}:${drawn(src)}`))
  } else for (const n of ["glyph", "placeholder"]) check(`QZ01 POSITIVE avatar — ${n}`, false, absent(`${AV.__err}`))
  // The portal account button hides the name below md (display:none removes it from the accessibility tree), so without a
  // label it is announced by its initials alone — the unnamed mobile button QU0 handed to the integrator.
  // (stripComments leaves a JSX comment's braces — `{}` — so empty brace pairs before the Button are allowed.)
  const NAMED_TRIGGER = /<DropdownMenuTrigger asChild>(?:\s*\{\s*\})*\s*<Button\b[^>]*\baria-label=\{`Account menu for \$\{displayName\}`\}[^>]*>/
  check("QZ01 NEGATIVE POSITIVE CONTROL: the finder refuses an account trigger with no label (the round-QZ shape)",
    !NAMED_TRIGGER.test('<DropdownMenuTrigger asChild>\n<Button variant="ghost" className="flex items-center gap-2 px-2">'))
  check("QZ01 POSITIVE the portal account menu button names what it opens at every width (the name text is hidden below md)",
    NAMED_TRIGGER.test(code("app/components/features/portal/base/PortalUserMenu.tsx")))

  section("C8 · QZ01 blank areas and a squeezed title")
  const hdr = code("app/components/layout/header.tsx")
  // The title row's class moved in wave 159 round QZ lane FC (same assertion, a wider one): from 768px it is the flex-1 row
  // with the 8rem floor from 1280px exactly as before; BELOW 768px it is a row of its own (order-last basis-full), because the
  // round-QZ review read "AI Com…" / "Dashb…" at 360 and 390 with six 40px buttons sharing the row.
  // PIN MOVED, ASSERTION KEPT (wave 159 round QZ, lane SH — SH3): the title + chip row still clips (overflow-hidden, the chip
  // never paints over the search); it now WRAPS, so at 768 the scope chip goes under the title instead of ending in "…".
  check("QZ01 POSITIVE from 1280px the top-bar title keeps at least 8rem (the round-Z \"Training & C…\" / no title at 1280) and has no floor below it (no sideways push on a phone); below 1280px the decisions link is icon + count and the primary action waits; the search narrows, the labelled Transactions shortcut waits for 2xl, the chip never paints over the search",
    /<div className="order-last min-w-0 basis-full md:order-none md:flex-1 xl:min-w-\[8rem\]">/.test(hdr) && /hidden w-44 shrink md:block xl:w-56 2xl:w-72/.test(hdr) && /2xl:inline-flex"\s*>\s*<FileText/.test(hdr) && /<span className="sr-only xl:not-sr-only">\{page\.decisions\.label\}<\/span>/.test(hdr) && /data-header-primary\s+className="[^"]*\bxl:inline-flex"/.test(hdr) && /<div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 overflow-hidden">/.test(hdr) && !/<div className="min-w-0 flex-1">\s*\{page\.crumbs/.test(hdr))
  if (fn(EF, "ExceptionsFirstPanel") && EXC.EXCEPTION_CATEGORIES) {
    const keys = Object.keys(EXC.EXCEPTION_CATEGORIES)
    const cat = (key: string, status: string) => ({ key, label: EXC.EXCEPTION_CATEGORIES[key].label, reader: EXC.EXCEPTION_CATEGORIES[key].reader ?? "", status, count: 0, reason: status === "withheld" ? "covers the whole brokerage" : null })
    const v = (cats: any[]) => ({ headline: "", scope: "team", activity: { status: "refused", total: null, windowStart: "2026-03-03T12:00:00Z", windowEnd: "2026-03-04T12:00:00Z", windowSource: "default_24h", denominator: "", buckets: [], unbucketed: 0, blindSpots: [] }, exceptions: [], categories: cats, handledAutomatically: { total: null, buckets: [], unbucketed: 0 } })
    const many = visible(render(h(EF.ExceptionsFirstPanel, { view: v([cat(keys[0], "published"), ...keys.slice(1).map((k) => cat(k, "withheld"))]), shape: "team", scopeLabel: "My team", now: new Date("2026-03-04T12:00:00Z") })))
    const one = visible(render(h(EF.ExceptionsFirstPanel, { view: v([cat(keys[0], "published"), cat(keys[1], "withheld")]), shape: "team", scopeLabel: "My team", now: new Date("2026-03-04T12:00:00Z") })))
    const n = keys.length - 1
    check(`QZ01 POSITIVE ${n} withheld areas read as ONE sentence naming each (not ${n} identical lines)`, new RegExp(`${n} areas are not shown in this view`).test(many) && (many.match(/is not shown in this view/g) ?? []).length === 0 && keys.slice(1).every((k) => many.includes(EXC.EXCEPTION_CATEGORIES[k].label)), many.slice(0, 300))
    check("QZ01 NEGATIVE POSITIVE CONTROL: a single withheld area keeps its own sentence (\"… is not shown in this view\")", new RegExp(`${EXC.EXCEPTION_CATEGORIES[keys[1]].label} is not shown in this view`).test(one))
  } else for (const n of ["one sentence", "control"]) check(`QZ01 POSITIVE withheld areas — ${n}`, false, absent("ExceptionsFirstPanel"))
  const panel = code("app/dashboard/admin/command-center/exceptions-first-panel.tsx")
  // Pin moved with the layout (wave 159 round QZ, fix lane FQ1): the sticky rail sat in its own grid column, which left a blank
  // column at >=1280 once the rail ended. The rail now floats right beside the work column at xl and the column runs full width
  // below it — same assertion: the rail sits BESIDE the work column on wide screens (and in reading order on a phone).
  check("QZ01 POSITIVE the decision rail sits beside the work column on wide screens (floated right at xl), and the trust card sits in the page gutter",
    /className="min-w-0 xl:float-right xl:ml-6 xl:w-\[25rem\] 2xl:w-\[27rem\]"/.test(panel) && /<div className="mx-6 mt-4"><TrustMeter /.test(ccPageCode))
  const shell = code("app/components/layout/app-shell.tsx")
  // The footer and the clearance must follow the PAGE, not main's first screen: inside the h-full wrapper, after {children}.
  // (stripComments leaves a JSX comment's braces — `{}` — so empty brace pairs between the elements are allowed.)
  // The clearance is h-24 below lg since wave 159 round QZ lane FC (was h-16): the launchers now dock ABOVE the bottom nav, a
  // rung higher than before, so the page's end needs that much more room to scroll clear of them — the same assertion.
  // PIN MOVED, ASSERTION KEPT (wave 159 round QZ, lane SH — SH4): below lg the clearance is now the dock's own height, read from
  // --launcher-base (h-[calc(var(--launcher-base)_+_4rem)]); the place it must sit — after the page, inside the wrapper — is unchanged.
  const CLEARANCE = 'className="h-\\[calc\\(var\\(--launcher-base\\)_\\+_4rem\\)\\] lg:h-20"'
  const AFTER_PAGE = new RegExp(`<div className="h-full">\\s*\\{children\\}(?:\\s*\\{\\s*\\})*\\s*<footer\\b[\\s\\S]*?<\\/footer>(?:\\s*\\{\\s*\\})*\\s*<div aria-hidden="true" data-launcher-clearance="" ${CLEARANCE} \\/>\\s*<\\/div>\\s*<\\/main>`)
  check("QZ01 NEGATIVE POSITIVE CONTROL: the finder refuses the round-Z shape (footer and clearance as siblings AFTER the h-full wrapper)",
    !AFTER_PAGE.test('<div className="h-full">{children}</div>\n<footer className="x"><a href="/legal">n</a></footer>\n<div aria-hidden="true" data-launcher-clearance="" className="h-[calc(var(--launcher-base)_+_4rem)] lg:h-20" />\n</main>'))
  check("QZ01 POSITIVE the rights notice and the launcher clearance follow the page's real end (inside the h-full wrapper, after the page) — and main keeps the bottom-nav padding the mobile simulator holds",
    AFTER_PAGE.test(shell) && /<main id="main-content"[^>]*pb-20 lg:pb-0/.test(shell))

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_QU0_PASS" : "WAVE159_QU0_FAIL")
  console.log(`BLIND SPOTS:
  · No page here was rendered by a running Next server: A–B are the manifest and the harness, C renders components and pure
    functions with react-dom/server. Whether the new plans capture cleanly is the integrator's \`scripts/preview/capture.ts\`
    run after merge; a plan whose page needs a provider or a table the fixture does not seed will show it there.
  · The manifest's seats and states are SOURCE signals (menus, gates, empty / error copy in the page's own folder); a state
    implemented in a component imported from elsewhere reads as "no", and a page linked only from inside another page shows
    no seat. The doc publishes these limits beside its numbers.
  · C6 proves the stylesheet rule and the markers; that the browser hides the launcher is measured by the lane's Chromium
    render (computed display), not here. C7 judges the shared wrapper's choice with the Radix avatar primitive replaced by a plain
    stand-in (Radix draws an image only after the browser loads it); the browser's own load / error handling is not exercised.
  · C2 drives the pure hierarchy rule; the egress adapter between it and describeScope is the existing
    resolveEgressScopeForViewer, unchanged.`)
  process.exit(failed === 0 ? 0 : 1)
}

void main().catch((e) => { console.log(`CRASH ${String((e as Error)?.stack ?? e).slice(0, 800)}`); console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE159_QU0_FAIL"); process.exit(1) })
