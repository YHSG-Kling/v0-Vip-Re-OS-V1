#!/usr/bin/env tsx
/**
 * scripts/wave159-fj-guard.ts (npm run test:wave159-fj) — WAVE 159 · ROUND QZ · FIX LANE FJ.
 *
 * The platform's all-tenants directory and one customer's page, the subscriptions console, the tenant's billing page and
 * Business administration's billing, lifted from what an independent reviewer read on the RUNNING app. Every correctness fix
 * is driven through the product's own door or component — the real actions on the in-memory database seeded with the QP world
 * (scripts/wave159-qp-world.ts), the real pages awaited as the server awaits them and rendered with react-dom/server — never a
 * copy. Only the session seams are stubbed (the signed-in person, next/*, and every server action the guard does not drive).
 * Each NEGATIVE is red at base and carries a POSITIVE CONTROL.
 *
 *   A. PEOPLE      the directory counts a customer's working members from the people themselves — not 0 when the onboarding
 *                  view is empty, not the view's invitation cross-product, not suspended / removed people or portal clients.
 *   B. PRICE       a customer being charged with no price on record says so (a health reason, "No price on record") — never
 *                  "$0.00" beside "Paying".
 *   C. REFUSALS    a refused read shows words and the right next step (never "permission denied for table …", never "clear the
 *                  filters" when none is set); the demo card does not say "No demo tenant yet" on a read it could not make.
 *   D. DRILL-IN    before a case is opened, the customer's page carries the directory's own facts for it — the same builder,
 *                  recorded as a directory view, with no records and no tenant_access.view row.
 *   E. DENIAL      the platform area answers a signed-in non-staff seat in place (what it is, who it is for, the way to their own
 *                  work) instead of bouncing them to /dashboard.
 *   F. BILLING     an agent reaches the billing page's own denial (the settings layout no longer bounces them) and it names who
 *                  keeps the plan · the plan card names the plan the ONE billing reader reports (not "No Plan") · no Cancel
 *                  without a subscription · no Stripe without a key.
 *   G. CONSOLE     the subscriptions console names plans in words and does not call $0 "collecting cleanly" when the
 *                  subscriptions being charged have no price on record.
 *   H. TENANT      Business administration's plan card offers a tenant "Manage subscription", not a Cancel only platform staff can run.
 *
 * Red at base:  W159FJ_ROOT=<the round-QZ base tree> NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fj-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fj-guard.ts
 * Last lines:   N passed, M failed · WAVE159_FJ_PASS | WAVE159_FJ_FAIL · BLIND SPOTS
 * Writes nothing. No live database, no provider, no model, no network.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { type MemClient, type Row } from "./in-memory-supabase"
import { world, rowsOf, audit, id, at, BA, BB, BC, BDEMO, U_OWN, U_AG1, U_SUP, U_SUPER, U_FORGED } from "./wave159-qp-world"

const ROOT = process.env.W159FJ_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const logged: string[] = []
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = (...a: unknown[]) => { logged.push(a.map(String).join(" ")) }; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__FJ = { React: null as any, mem: null as MemClient | null, authUser: null as any, pathname: "/", auth: null as any }
const S = "globalThis.__FJ"
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.mem }`,
  "@/lib/supabase/server": `export async function createClient(){ return { auth: { getUser: async () => ({ data: { user: ${S}.authUser }, error: null }) }, from: (t) => ${S}.mem.from(t) } }; export async function createServerClient(){ return (await createClient()) }`,
  "next/headers": `export async function headers(){ return new Map([["user-agent", "wave159-fj-guard"]]) } export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){} } }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export function unstable_cache(f){ return f }",
  "next/navigation": `export function redirect(u){ const e = new Error("NEXT_REDIRECT " + u); e.digest = "NEXT_REDIRECT;" + u; throw e } export function notFound(){ throw new Error("NEXT_NOT_FOUND") } export function useRouter(){ return { push(){}, replace(){}, refresh(){}, prefetch(){}, back(){} } } export function usePathname(){ return ${S}.pathname } export function useSearchParams(){ return new URLSearchParams() }`,
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "@/lib/ai/models": `const no = async () => { throw new Error("model seam: no model call in this proof") }; export const AI_TASK_ROUTING = {}; export function modelIdentityFor(){ return { provider: "fixture", model: "fixture" } } export function selectModelForTask(){ return "fixture" } export class AIFairUseError extends Error {} export const generateAIResponse = no, generateObjectRouted = no, generateTextRouted = no, streamTextRouted = no, generateSimpleText = no, generatePublicContent = no, generateOutboundMessage = no`,
  "@/lib/teams/team-scope": `export async function leadsAgentsTeam(){ return { ok: true, leads: false, ledTeamId: null } }`,
}
const PANEL = (name: string) => `export function ${name}() { return ${S}.React.createElement('div', null, 'existing panel (not part of this proof)') }`
/** Stubs that apply only to ONE importer — the page or layout under test — so every other module keeps its real import. */
const SCOPED: Array<{ parent: RegExp; spec: string; code: string }> = [
  // The two directory pages' own capability gate (the QP screens' seam): the ACTIONS they call still run the real gate.
  ...[/superadmin\/brokerages\/page\.tsx$/, /superadmin\/brokerages\/\[id\]\/page\.tsx$/].map((parent) => ({ parent, spec: "@/lib/auth/platform-guard",
    code: `export async function requirePlatformCapability(){ return { ok: true, userId: ${S}.authUser?.id ?? null, role: "support", access: "full", error: null } }` })),
  ...[["./brokerage-actions", "BrokerageActions"], ["./tenant-setup-panel", "TenantSetupPanel"], ["./tenant-readiness-panel", "TenantReadinessPanel"],
    ["./tenant-entitlements-panel", "TenantEntitlementsPanel"], ["./tenant-autonomy-panel", "TenantAutonomyPanel"], ["./tenant-snapshots-panel", "TenantSnapshotsPanel"],
    ["./tenant-import-panel", "TenantImportPanel"], ["./tenant-crm-pull-panel", "TenantCrmPullPanel"], ["./portal-clients-panel", "PortalClientsPanel"],
    ["./listing-sources-panel", "ListingSourcesPanel"]].map(([spec, name]) => ({ parent: /superadmin\/brokerages\/\[id\]\/page\.tsx$/, spec, code: PANEL(name) })),
  { parent: /app\/settings\/layout\.tsx$/, spec: "@/lib/auth/useAuth", code: `export function useAuth(){ return ${S}.auth }` },
  { parent: /app\/settings\/layout\.tsx$/, spec: "@/app/components/settings/SettingsSidebar", code: "export function SettingsSidebar(){ return null }" },
  { parent: /app\/settings\/billing\/page\.tsx$/, spec: "@/lib/identity/ensure-agent-context", code: "export async function ensureAgentContextInPlace(){ return { ok: true } }" },
]
/** The server actions this guard DRIVES for real; every other app/actions module is a stub of its exports (a client component
 *  imports actions it only calls on a click). */
const DRIVE = ["app/actions/superadmin/brokerage-management.ts", "app/actions/superadmin/subscription-oversight.ts"].map((p) => pathToFileURL(join(ROOT, p)).href)
const ACTIONS_DIR = pathToFileURL(join(ROOT, "app/actions/")).href
function actionStub(file: URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "guard stub" })`).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    const parent = decodeURIComponent(String(ctx?.parentURL ?? "")).split("?")[0]
    for (const s of SCOPED) if (s.spec === spec && s.parent.test(parent)) return { url: dataUrl(s.code), shortCircuit: true }
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    let target = spec
    // tsconfig: "@/components/*" → ./app/components/* (the more specific pattern), every other "@/" → ./
    if (spec.startsWith("@/components/")) { const a = aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`); if (a) target = pathToFileURL(a).href }
    else if (spec.startsWith("@/")) { const a = aliasPath(spec.slice(2)); if (a) target = pathToFileURL(a).href }
    const r = next(target, ctx)
    const path = String(r?.url ?? "").split("?")[0]
    if (path.startsWith(ACTIONS_DIR) && /\.tsx?$/.test(path) && !DRIVE.includes(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
globalThis.fetch = (async (u: unknown) => { throw new Error(`network refused in proof: ${String(u).slice(0, 80)}`) }) as typeof fetch
delete process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
const load = async (p: string, query = ""): Promise<any> => {
  if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }
  try { return await import(pathToFileURL(join(ROOT, p)).href + query) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } }
}
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const call = async (f: any, ...a: any[]): Promise<any> => (f ? quiet(() => f(...a)) : { absent: true })
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim()
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)

/** Sign a person in (the cookie client's auth user) on world `w` for the length of `f`. */
async function as<R>(w: MemClient, uid: string | null, f: () => Promise<R>): Promise<R> {
  const prev = { mem: G.__FJ.mem, authUser: G.__FJ.authUser }
  G.__FJ.mem = w
  G.__FJ.authUser = uid ? { id: uid, email: `seat-${uid.slice(-2)}@example.test`, last_sign_in_at: new Date().toISOString() } : null
  try { return await f() } finally { G.__FJ.mem = prev.mem; G.__FJ.authUser = prev.authUser }
}
/** A tenant person's row, the QP world's shape. */
const person = (uid: string, b: string, t: string, extra: Partial<Row> = {}): Row =>
  ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id: null, team_id: null, status: "active", deleted_at: null, first_name: `Person ${uid.slice(-2)}`, last_name: "Example", email: `p-${uid.slice(-2)}@example.test`, created_at: at(-500), ...extra })
/** Working members of a customer, counted here from the rows (not by the product's helper): present, not suspended or inactive,
 *  and not a portal client or a vendor. */
const membersOf = (w: MemClient, b: string) => rowsOf(w, "users").filter((u) => u.brokerage_id === b && !u.deleted_at && u.status !== "suspended" && u.status !== "inactive" && u.user_type !== "contact" && u.user_type !== "vendor").length

async function main() {
  console.log(`WAVE 159 ROUND QZ — FIX LANE FJ GUARD  root: ${AT_BASE ? ROOT : "worktree"}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__FJ.React = React
  G.React = React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  /** Await a server page / layout as the server would, then render what it returned. */
  const page = async (f: any, props: any): Promise<string> => {
    if (!f) return "NOT LOADED"
    const el = await quiet(() => f(props))
    if (el && typeof el === "object" && "__threw" in (el as any)) return `THREW ${(el as any).__threw}`
    return render(h("main", null, el as any))
  }

  const BM = await load("app/actions/superadmin/brokerage-management.ts")
  const IMP = await load("lib/platform/impersonation.ts")
  const list = fn(BM, "listBrokeragesAction"), detail = fn(BM, "getBrokerageDetailAction")
  check("FJ0 the product doors load (listBrokeragesAction, getBrokerageDetailAction)", !!list && !!detail, BM.__err)
  const PRICE_MISSING: string = typeof IMP.PRICE_MISSING_REASON === "string" ? IMP.PRICE_MISSING_REASON : "Paying, but no price on record"
  const Directory = (await load("app/dashboard/superadmin/brokerages/page.tsx")).default
  const Detail = (await load("app/dashboard/superadmin/brokerages/[id]/page.tsx")).default
  const row = (r: any, b: string) => (r?.rows ?? []).find((x: any) => x.id === b)

  // ═══ A. PEOPLE ════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · the directory counts each customer's people from the people themselves")
  {
    // The capture backend's shape: v_brokerage_onboarding_progress holds no rows. Alpha also gains a suspended agent, a removed
    // agent and a portal client — none is a working member.
    const odd = (w: Record<string, Row[]>) => w.users.push(
      person(id("4", 51), BA, "agent", { status: "suspended" }), person(id("4", 52), BA, "agent", { deleted_at: at(-60) }), person(id("4", 53), BA, "contact"))
    const wA = world((s) => { s.v_brokerage_onboarding_progress = []; odd(s) })
    const r = await as(wA, U_SUP, () => call(list, { sort: "name" }))
    const alpha = row(r, BA), gamma = row(r, BC)
    check("A1 NEGATIVE (red at base: \"People 0\" — the count came from a view the capture backend leaves empty) — Alpha shows its 30 working members and Gamma its 5; the suspended, removed and portal-client rows are not counted",
      r?.ok === true && alpha?.team_member_count === membersOf(wA, BA) && membersOf(wA, BA) === 30 && gamma?.team_member_count === 5,
      { ok: r?.ok, error: r?.error, alpha: alpha?.team_member_count, gamma: gamma?.team_member_count, expected: membersOf(wA, BA) })
    const wA2 = world((s) => { s.v_brokerage_onboarding_progress = []; odd(s); s.users.push(person(id("4", 54), BA, "agent")) })
    const r2 = await as(wA2, U_SUP, () => call(list, { sort: "name" }))
    check("A1 POSITIVE CONTROL — one more active agent in Alpha moves its count to 31 (the counter sees people, it is not a constant)",
      row(r2, BA)?.team_member_count === 31, row(r2, BA)?.team_member_count)
    // The live view's join is brokerages × invitations × users: 3 invitations and 30 members read 90 / 90. The directory must not.
    const wI = world((s) => {
      s.v_brokerage_onboarding_progress = [{ brokerage_id: BA, team_member_count: 90, pending_invites: 90 }]
      s.user_invitations = [1, 2, 3].map((n) => ({ id: id("4", 60 + n), brokerage_id: BA, status: "pending", email: `invite-${n}@example.test` })).concat([{ id: id("4", 64), brokerage_id: BA, status: "accepted", email: "joined@example.test" }])
    })
    const ri = await as(wI, U_SUP, () => call(list, { sort: "name" }))
    check("A2 NEGATIVE (red at base: the view's invitation cross-product printed 90 members and 90 invited) — Alpha shows 30 members and 3 pending invitations",
      row(ri, BA)?.team_member_count === 30 && row(ri, BA)?.pending_invites === 3, { members: row(ri, BA)?.team_member_count, invited: row(ri, BA)?.pending_invites })
    check("A2 POSITIVE CONTROL — the accepted invitation is not pending, and Beta (no invitations) reads 0 invited and its 1 member",
      row(ri, BB)?.pending_invites === 0 && row(ri, BB)?.team_member_count === 1, { beta: [row(ri, BB)?.team_member_count, row(ri, BB)?.pending_invites] })
    const wR = world(undefined, { refuse: { users: "permission denied for table users" } })
    const rr = await as(wR, U_SUPER, () => call(list, { sort: "name" }))
    check("A3 fail closed — a refused people read is a refusal of the page, never a column of zeroes", rr?.ok !== true, rr?.ok)
  }

  // ═══ B. PRICE ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · a customer charged with no price on record says so — never \"$0.00\" beside \"Paying\"")
  {
    const wB = world((s) => { s.v_platform_margin = [] })
    const r = await as(wB, U_SUP, () => call(list, { sort: "name" }))
    const beta = row(r, BB), demo = row(r, BDEMO)
    check("B1 NEGATIVE (red at base: mrr 0 read as a price) — Beta (active, nothing on record) carries price_on_record false and the health reason \"" + PRICE_MISSING + "\"; three charged customers are counted, the demo showroom is not",
      beta?.price_on_record === false && (beta?.health_reasons ?? []).includes(PRICE_MISSING) && r?.totals?.paying_without_price === 3 && !(demo?.health_reasons ?? []).includes(PRICE_MISSING),
      { beta: beta && { price: beta.price_on_record, reasons: beta.health_reasons }, totals: r?.totals })
    const rp = await as(world(), U_SUP, () => call(list, { sort: "name" }))
    check("B1 POSITIVE CONTROL — with prices on record (the QP world's margins) Beta carries price_on_record true, no such reason, and 0 are flagged",
      row(rp, BB)?.price_on_record === true && !(row(rp, BB)?.health_reasons ?? []).includes(PRICE_MISSING) && rp?.totals?.paying_without_price === 0, rp?.totals)
    const noPrice = visible(await as(wB, U_SUP, () => page(Directory, { searchParams: Promise.resolve({}) })))
    check("B2 NEGATIVE (red at base: the directory printed \"$0.00\" for every customer and \"$0.00 monthly revenue\" over them) — the rows say \"No price on record\", the header says there is no revenue on record and why, and no $0.00 is printed",
      noPrice.includes("No price on record") && !noPrice.includes("$0.00") && /no monthly revenue on record/.test(noPrice) && /3 paying customers have no monthly price on record/.test(noPrice), noPrice.slice(0, 400))
    const priced = visible(await as(world(), U_SUP, () => page(Directory, { searchParams: Promise.resolve({}) })))
    check("B2 POSITIVE CONTROL — with prices on record the page prints them (Alpha's $299.00, Beta's $99.00, the $597.00 total): the finder sees money when there is money; the demo showroom reads \"Demo, not billed\"",
      priced.includes("$299.00") && priced.includes("$99.00") && priced.includes("$597.00 monthly revenue on record") && !priced.includes("No price on record") && priced.includes("Demo, not billed"), priced.slice(0, 400))
  }

  // ═══ C. REFUSALS ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · a refused read shows words and the right next step; the demo card does not fail open")
  {
    const RAW = "permission denied for table brokerages"
    const wR = () => world(undefined, { refuse: { brokerages: RAW } })
    logged.length = 0
    const html = await as(wR(), U_SUP, () => page(Directory, { searchParams: Promise.resolve({}) }))
    const text = visible(html)
    check("C1 NEGATIVE (red at base: the page printed the database's refusal in red) — no \"permission denied\" on the page; it says the directory could not be loaded",
      !/permission denied/i.test(text) && /couldn't load the tenant directory/i.test(text), text.slice(0, 400))
    check("C1 POSITIVE CONTROL — the refusal really happened: the raw message was LOGGED for the operator (the finder sees it there)",
      logged.some((l) => l.includes(RAW)), logged.slice(0, 3))
    check("C2 NEGATIVE (red at base: \"Clear the filters\" offered with no filter set) — with no filter, the next step is \"Try again\" and no clear-filters step is offered; no \"Add subscriber manually\" over an unread directory",
      /Try again/.test(text) && !/Clear (the )?filters/i.test(text) && !/Add subscriber manually/.test(text), text.slice(0, 400))
    const filtered = visible(await as(wR(), U_SUP, () => page(Directory, { searchParams: Promise.resolve({ health: "at_risk" }) })))
    const unknownFilter = visible(await as(world(), U_SUP, () => page(Directory, { searchParams: Promise.resolve({ health: "bogus" }) })))
    check("C2 POSITIVE CONTROL — with a filter set the same refusal also offers \"Clear filters\", and an unknown filter value is answered with \"Clear the filters\"",
      /Clear filters/.test(filtered) && /Clear the filters/.test(unknownFilter), { filtered: filtered.slice(0, 200), unknownFilter: unknownFilter.slice(0, 200) })

    const DT = await load("lib/platform/demo-tenant.ts")
    const snap = fn(DT, "getDemoTenantSnapshot")
    const refused = await as(wR(), U_SUPER, () => call(snap))
    const fine = await as(world(), U_SUPER, () => call(snap))
    check("C3 NEGATIVE (red at base: a refused read came back as exists:false — \"no demo tenant\") — the snapshot says it could not be read",
      refused?.exists === false && refused?.unreadable === true, refused)
    check("C3 POSITIVE CONTROL — on a readable database the showroom is found (exists, its name)", fine?.exists === true && fine?.brokerage?.name === "Showroom", fine?.exists)
    const CARD = await load("app/dashboard/superadmin/brokerages/demo-showcase-card.tsx")
    const card = (status: any) => visible(CARD.DemoShowcaseCard ? render(h(CARD.DemoShowcaseCard, { status })) : "NOT LOADED")
    const unread = card({ exists: false, unreadable: true }), noStatus = card(null), none = card({ exists: false })
    check("C4 NEGATIVE (red at base: the card said \"No demo tenant yet\" and offered Create over a read it could not make) — an unreadable or missing status offers no Create and says the status is unavailable",
      !/No demo tenant yet/.test(unread) && !/No demo tenant yet/.test(noStatus) && /status unavailable/i.test(unread) && !/Create/i.test(unread), { unread: unread.slice(0, 200), noStatus: noStatus.slice(0, 200) })
    check("C4 POSITIVE CONTROL — a status READ as \"no demo tenant\" still says so and offers to create one", /No demo tenant yet/.test(none) && /Create/i.test(none), none.slice(0, 200))
  }

  // ═══ D. DRILL-IN ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · before a case is opened, the customer's page carries the directory's own facts for it")
  {
    const wD = world()
    const r = await as(wD, U_SUP, () => call(detail, BA))
    const s = r?.gate?.summary
    check("D1 NEGATIVE (red at base: the gate showed a name and a form, nothing the directory had just shown) — the gate carries Alpha's directory row: plan, 30 people, 2 offices, at risk",
      r?.ok === false && r?.needsGrant === true && s?.id === BA && s?.team_member_count === 30 && s?.offices === 2 && s?.health === "at_risk" && s?.plan_tier === "multi_location",
      s ? { people: s.team_member_count, offices: s.offices, health: s.health } : { error: r?.error, gate: r?.gate && Object.keys(r.gate) })
    const dirViews = audit(wD, "tenant_directory.view")
    check("D2 the summary is RECORDED before it is shown — one tenant_directory.view row naming Alpha and the actor — and no tenant_access.view row (no records were opened)",
      dirViews.length === 1 && dirViews[0].target_id === BA && dirViews[0].actor_user_id === U_SUP && audit(wD, "tenant_access.view").length === 0,
      { dir: dirViews.map((v) => [v.target_id, v.actor_user_id]), access: audit(wD, "tenant_access.view").length })
    const wT = world()
    const tenant = await as(wT, U_OWN, () => call(detail, BA))
    check("D2 POSITIVE CONTROL — a tenant's own owner asking the same door gets no gate summary and leaves no directory view",
      tenant?.ok === false && !tenant?.gate?.summary && audit(wT, "tenant_directory.view").length === 0, tenant?.error)
    const shown = visible(await as(world(), U_SUP, () => page(Detail, { params: Promise.resolve({ id: BA }), searchParams: Promise.resolve({}) })))
    check("D3 NEGATIVE (red at base) — the page draws it: \"At a glance\", the plan in words (Multi-Location), and that the view is recorded; the case form is still there",
      /At a glance/.test(shown) && /Multi-Location/.test(shown) && /This view is recorded/.test(shown) && /purpose/i.test(shown), shown.slice(0, 500))
  }

  // ═══ E. DENIAL ════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("E · the platform area answers a non-staff seat in place, not with a bounce")
  {
    const LAYOUT = (await load("app/dashboard/superadmin/layout.tsx")).default
    const CHILD = "FJ-CHILD-MARK"
    const kid = h("p", null, CHILD)
    const owner = await as(world(), U_OWN, () => page(LAYOUT, { children: kid }))
    const agent = await as(world(), U_AG1, () => page(LAYOUT, { children: kid }))
    check("E1 NEGATIVE (red at base: redirect(\"/dashboard\") — the broker owner landed on the agent dashboard with no word of why) — the owner reads what the area is and who it is for, with one link to Business administration, and nothing below the gate",
      /all-tenants area is not open to your role/.test(visible(owner)) && /platform staff/.test(visible(owner)) && /href="\/settings\/users"/.test(owner) && !owner.includes(CHILD), owner.slice(0, 300))
    check("E1 an agent is pointed to their own dashboard (/dashboard), not to Business administration", /href="\/dashboard"/.test(agent) && !/\/settings\/users/.test(agent) && !agent.includes(CHILD), agent.slice(0, 300))
    const staff = await as(world(), U_SUP, () => page(LAYOUT, { children: kid }))
    const nobody = await as(world(), null, () => page(LAYOUT, { children: kid }))
    check("E1 POSITIVE CONTROL — a support seat sees the area (the child renders), and a signed-out request still goes to sign-in",
      staff.includes(CHILD) && /NEXT_REDIRECT \/login/.test(nobody), { staff: staff.slice(0, 120), nobody: nobody.slice(0, 120) })
  }

  // ═══ F. BILLING ═══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("F · the tenant's billing page: the agent's denial is reached, the plan is the ONE reader's, no Cancel or Stripe without a basis")
  {
    const SL = (await load("app/settings/layout.tsx")).default
    const CHILD = "FJ-SETTINGS-CHILD"
    const settings = (path: string, roles: string[]) => {
      G.__FJ.pathname = path
      G.__FJ.auth = { user: { id: U_AG1 }, userContext: { roles }, loading: false }
      return SL ? render(h(SL, null, h("p", null, CHILD))) : "NOT LOADED"
    }
    check("F1 NEGATIVE (red at base: the client layout threw an agent's /settings/billing away and landed them on the agent dashboard) — the agent reaches the billing page, whose own server gate answers",
      settings("/settings/billing", ["agent"]).includes(CHILD), settings("/settings/billing", ["agent"]).slice(0, 200))
    check("F1 POSITIVE CONTROL — the brokerage-wide sections stay admin-only (an agent at /settings/users renders nothing), and a broker owner reaches billing",
      !settings("/settings/users", ["agent"]).includes(CHILD) && settings("/settings/billing", ["broker_owner"]).includes(CHILD))

    const BILL = (await load("app/settings/billing/page.tsx")).default
    const oneOwner = world((s) => { s.users = s.users.filter((u) => u.id !== U_FORGED) })
    const denied = await as(oneOwner, U_AG1, () => page(BILL, {}))
    const dt = visible(denied)
    check("F2 NEGATIVE (red at base: \"open to your broker, broker owner and brokerage admins\" — whom to ask, unnamed) — the agent's denial names the broker owner (Dana Reyes) and what to ask; no invoice, no card, no plan",
      /The billing page is not open to your role/.test(dt) && /Dana Reyes/.test(dt) && /change the plan or seats/.test(dt) && !/invoice/i.test(dt) && !/Cancel/i.test(dt), dt.slice(0, 300))
    const twoOwners = visible(await as(world(), U_AG1, () => page(BILL, {})))
    check("F2 POSITIVE CONTROL — with two broker-owner rows (the world's forged one included) no name is guessed: the role words stand",
      /The billing page is not open to your role/.test(twoOwners) && !/Dana Reyes|Riley Shaw/.test(twoOwners) && /broker owner/.test(twoOwners), twoOwners.slice(0, 300))

    const PC = await load("app/settings/billing/current-plan-card.tsx")
    const later = new Date(Date.now() + 20 * 86_400_000).toISOString()
    const facts = { label: "Multi-Location", tierKey: "multi_location", status: "active", renewsOn: later, cancelAt: null, seatsInUse: 9, seatLimit: null }
    const sub = { id: "sub-fj-1", status: "active", current_period_end: later, subscription_tiers: null }
    const planCard = (props: any) => visible(PC.CurrentPlanCard ? render(h(PC.CurrentPlanCard, { tier: null, tiers: [], brokerageId: BA, ...props })) : "NOT LOADED")
    const chosen = planCard({ subscription: sub, plan: facts })
    check("F3 NEGATIVE (red at base: \"No Plan\" beside Active, a renewal date and Cancel — the card read the subscription's tier embed) — the card names the plan the billing reader reports and its 9 revenue seats",
      /Multi-Location/.test(chosen) && !/No Plan/i.test(chosen) && /9 revenue seats/.test(chosen), chosen.slice(0, 400))
    const noSub = planCard({ subscription: null, plan: facts })
    check("F3 POSITIVE CONTROL — Cancel is offered over a subscription row (the finder sees it) and not without one",
      /Cancel subscription/i.test(chosen) && !/Cancel subscription/i.test(noSub), { withSub: /Cancel subscription/i.test(chosen), noSub: noSub.slice(0, 200) })
    const unread = planCard({ subscription: sub, plan: null, planError: "x" })
    check("F3 an unreadable plan says so — never \"No Plan\", never Cancel", !/No Plan/i.test(unread) && !/Cancel subscription/i.test(unread) && /could(n't| not) be (read|shown)/i.test(unread), unread.slice(0, 200))
    const UM = await load("app/settings/billing/upgrade-modal.tsx")
    const none = planCard({ subscription: null, plan: { ...facts, label: null, tierKey: null, status: null } })
    check("F4 NEGATIVE (red at base: loadStripe(undefined) behind an enabled button) — with no publishable key online payment is NOT ready and the plan button says why",
      // Pin moved (wave 159 round QZ, lane FQ7): the note's words changed ("Online payment isn't switched on for your account yet")
      // and the main action became the one that works ("Contact us to choose your plan"); the rule — no key, the screen says why —
      // is the same. Either spelling passes so the base still reads red only for the loadStripe(undefined) defect.
      UM.ONLINE_PAYMENT_READY === false && /Online payment (is not set up in this environment|isn't switched on for your account)/.test(none) && /haven't chosen a plan yet/i.test(none), { ready: UM.ONLINE_PAYMENT_READY ?? absent("ONLINE_PAYMENT_READY"), none: none.slice(0, 200) })
    process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = "pk_test_fj_guard_only"
    const UMk = await load("app/settings/billing/upgrade-modal.tsx", "?with-key")
    delete process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
    check("F4 POSITIVE CONTROL — the same module with a key set reports online payment ready", UMk.ONLINE_PAYMENT_READY === true, UMk.ONLINE_PAYMENT_READY ?? UMk.__err)
  }

  // ═══ G. CONSOLE ═══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("G · the subscriptions console: plans in words, and no all-clear over charges with no price")
  {
    // Every subscription in good standing (no past-due, no unpaid invoice, renewal well out) — the case the base console called
    // "collecting cleanly" at $0.
    const calm = (s: Record<string, Row[]>) => {
      for (const r of s.subscriptions) { r.status = "active"; r.current_period_end = at(60 * 24 * 40); r.trial_end = null }
      s.billing_invoices = []
    }
    const SO = await load("lib/platform/subscription-oversight.ts")
    const loadO = fn(SO, "loadSubscriptionOversight")
    const wG = world(calm)
    const o = await as(wG, U_SUPER, () => call(loadO, wG))
    const tiers = (o?.rows ?? []).map((r: any) => r.tier)
    check("G1 NEGATIVE (red at base: the console printed the raw key \"multi_location\" beside the directory's \"Multi-Location\") — every plan is named in words",
      (o?.rows ?? []).length === 4 && tiers.includes("Multi-Location") && tiers.includes("Team") && tiers.every((t: string) => !/_/.test(t)), tiers)
    const SUBS = (await load("app/dashboard/superadmin/subscriptions/page.tsx")).default
    const unpriced = visible(await as(wG, U_SUPER, () => page(SUBS, undefined)))
    check("G2 NEGATIVE (red at base: \"$0.00 MRR is collecting cleanly\" over three active subscriptions with no price) — no all-clear; the read says which subscriptions have no price on record",
      !/collecting cleanly/.test(unpriced) && /no price on record/i.test(unpriced) && !/multi_location/.test(unpriced), unpriced.slice(0, 500))
    // The demo showroom has no subscription by design and the console counts it as "no subscription attached" (an attention
    // item of its own), so the all-clear world leaves it out; the three plans are priced alike so no one account is 40% of the
    // book (the console's concentration warning, also an attention item).
    const wP = world((s) => {
      calm(s)
      s.brokerages = s.brokerages.filter((b) => b.id !== BDEMO)
      s.subscription_tiers = [["team", "Team", 9900], ["brokerage", "Brokerage", 9900], ["multi_location", "Multi-Location", 9900], ["solo_agent", "Solo", 4900]]
        .map(([name, display, cents], i) => ({ id: id("7", 40 + i), tier_name: name, display_name: display, monthly_price_cents: cents }))
    })
    const priced = visible(await as(wP, U_SUPER, () => page(SUBS, undefined)))
    check("G2 POSITIVE CONTROL — with every plan priced the console does give its all-clear (the finder sees the phrase), and prints Beta's $99.00",
      /collecting cleanly/.test(priced) && /\$99(\.00)?/.test(priced) && !/no price on record/i.test(priced.replace(/price on record\./g, "")), priced.slice(0, 500))
    const wX = world(calm, { refuse: { subscriptions: "permission denied for table subscriptions" } })
    const refusedPage = visible(await as(wX, U_SUPER, () => page(SUBS, undefined)))
    check("G3 fail closed — a refused subscription read is said in words (no database text, no all-clear, no empty roster)",
      /could not be read/i.test(refusedPage) && !/permission denied/i.test(refusedPage) && !/collecting cleanly|Nothing needs intervention/.test(refusedPage), refusedPage.slice(0, 300))
  }

  // ═══ H. TENANT ════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("H · Business administration's plan card: a tenant manages, platform staff cancel")
  {
    const STC = await load("app/components/features/admin/subscription-tier-card.tsx")
    const tcard = (extra: Record<string, unknown>) => visible(STC.SubscriptionTierCard ? render(h(STC.SubscriptionTierCard, { brokerageId: BA, tierName: "Multi-Location", status: "active", ...extra })) : "NOT LOADED")
    const tenant = tcard({}), staff = tcard({ platformControls: true })
    // Pin moved (wave 159 round QZ, lane FQ7): the tenant's way to their plan is now a plain link, "Plan details, invoices and plan
    // changes" (it was a second button, "Manage subscription", beside the header's "Manage billing"). The rule is the same.
    check("H1 NEGATIVE (red at base: a solid red \"Cancel Subscription\" that only a platform superadmin's door accepts) — a tenant admin is offered the way to their plan page, not Cancel",
      !/Cancel/i.test(tenant) && /Manage subscription|Plan details, invoices and plan changes/.test(tenant), tenant.slice(0, 200))
    check("H1 POSITIVE CONTROL — with platform controls the Cancel is there (the finder sees it)", /Cancel subscription/i.test(staff), staff.slice(0, 200))
  }

  console.log(`\n${passed} passed, ${failed} failed · ${failed === 0 ? "WAVE159_FJ_PASS" : "WAVE159_FJ_FAIL"}${AT_BASE ? ` (ROOT=${ROOT})` : ""}`)
  console.log("BLIND SPOTS: rendered under react-dom/server — no browser, so widths (360/390/1440), the sticky Open column, wrapping and")
  console.log("  overlap are not measured here; effects do not run (the settings layout's redirect is judged by what it renders, the seat")
  console.log("  door card's loaded state and the overage calculator's button are not driven); the in-memory database stands in for")
  console.log("  PostgREST (RLS is not modelled: the session client is the same store); the live v_brokerage_onboarding_progress")
  console.log("  definition is not read here (the cross-product is modelled by its numbers). The shared shell is not rendered.")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed · WAVE159_FJ_FAIL`); process.exit(1) })
