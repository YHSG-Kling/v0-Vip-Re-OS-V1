#!/usr/bin/env tsx
/**
 * scripts/wave159-fi-guard.ts (npm run test:wave159-fi) — WAVE 159 · ROUND QZ · FIX LANE FI.
 *
 * The people / roles / seats screens an independent reviewer failed on the RUNNING app, and the three operations consoles
 * beside them. Every correctness fix is driven through the product's own page, component or server action (react-dom/server
 * renders; actions driven on a fake database), never a copy of it; each NEGATIVE is red at base and carries a POSITIVE CONTROL.
 *
 *   A. USERS (/dashboard/admin/users)  no "repaired on first login" promise — the coordinator gap is named with its writer ·
 *      no raw role key · the "Holds a seat" chips are the header's seat count, row by row · a refused setup read says so
 *      instead of flagging every account.
 *   B. COORDINATOR                     a refused profile read is not "no profile" · the missing-profile card names who can
 *      fix it and offers two real next steps (never a loop to /dashboard) · the "ask an admin" action, driven: tenant and
 *      person from the session, refuses a non-coordinator / an existing profile / a refused read, sends once.
 *   C. COMPLIANCE                      the risk score is the BROKERAGE's (session tenant, not the officer's own id) · an
 *      unmeasured part is left out, never a neutral 50 · a refused read refuses · nothing reviewed is "Nothing checked yet",
 *      not "All Compliance Checks Passing" · the quiet-day line is the officer's, not an agent's "growth work".
 *   D. SUPPORT                         a failed spend read never says "within budget" · money is grouped ($2,500.00) · the
 *      console leads with the customers, each a door onto the audited tenant page, with plan words.
 *   E. ASSIGNMENT RULES                the preview never prints an id, names the outcome of a manual / capacity rule · the
 *      empty state sits outside the table · phones get stacked rule cards · the copy says contacts and the lead desk.
 *   F. SETTINGS → USERS                a refused own-row read is "we couldn't load", not a role refusal · ONE people list,
 *      read through the scoped ledger door: a team lead sees only their own team, with no tenant-wide cards · Invite is
 *      in the hero · clients are clients, "Not counted" is the tile's rows · SSO internals sit behind Technical details ·
 *      role words, not keys · "Card payments", not "Off in this environment".
 *
 * Red at base:  W159FI_ROOT=<the round-QZ base tree> NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fi-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fi-guard.ts
 * Last lines:   N passed, M failed · WAVE159_FI_PASS | WAVE159_FI_FAIL · BLIND SPOTS
 * Writes nothing.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159FI_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** comments removed (strings kept: the copy under test IS strings) — a tombstone naming the old words is not a use. */
const code = (f: string) => stripComments(raw(f))

// ── the fake database (the pages and actions under test read through it; nothing touches a real one) ─────────────────────
type Row = Record<string, any>
type Op = ["eq" | "gte" | "lte" | "in", string, unknown]
function fakeDb(tables: Record<string, Row[]>, refuse: ReadonlySet<string> = new Set()) {
  const reads: Array<{ table: string; filters: Op[] }> = []
  const inserted: Array<{ table: string; rows: Row[] }> = []
  const from = (table: string) => {
    const filters: Op[] = []
    reads.push({ table, filters })
    let single: "none" | "maybe" | "one" = "none"
    // An UPDATE (the action ledger settles its own claim row) patches the rows its filters match, as the database does.
    let patch: Row | null = null
    const run = () => {
      if (refuse.has(table)) return { data: null, error: { message: `permission denied for table ${table}`, code: "42501" } }
      const rows = (tables[table] ?? []).filter((r) => filters.every(([op, col, v]) =>
        op === "eq" ? r[col] === v : op === "gte" ? String(r[col]) >= String(v) : op === "lte" ? String(r[col]) <= String(v) : (v as unknown[]).includes(r[col])))
      if (patch) for (const r of rows) Object.assign(r, patch)
      if (single !== "none") return { data: rows[0] ?? null, error: single === "one" && !rows[0] ? { message: "no rows", code: "PGRST116" } : null }
      return { data: rows, error: null }
    }
    const b: any = {
      select: () => b, order: () => b, limit: () => b, or: () => b, not: () => b, neq: () => b, is: () => b, range: () => b, filter: () => b,
      eq: (c: string, v: unknown) => { filters.push(["eq", c, v]); return b },
      gte: (c: string, v: unknown) => { filters.push(["gte", c, v]); return b },
      lte: (c: string, v: unknown) => { filters.push(["lte", c, v]); return b },
      in: (c: string, v: unknown[]) => { filters.push(["in", c, v]); return b },
      maybeSingle: () => { single = "maybe"; return Promise.resolve(run()) },
      single: () => { single = "one"; return Promise.resolve(run()) },
      then: (res: any, rej: any) => Promise.resolve(run()).then(res, rej),
      update: (p: Row) => { patch = p; return b },
      insert: (rows: Row | Row[]) => {
        // The database fills `id` from its default (gen_random_uuid()), so an insert that names no id still reads one back.
        const arr = (Array.isArray(rows) ? rows : [rows]).map((r) => (r && r.id == null ? { ...r, id: globalThis.crypto.randomUUID() } : r))
        const result = refuse.has(table) ? { data: null, error: { message: `permission denied for table ${table}`, code: "42501" } } : { data: arr, error: null }
        if (!result.error) { (tables[table] ??= []).push(...arr); inserted.push({ table, rows: arr }) }
        const ib: any = { select: () => ib, single: () => Promise.resolve({ ...result, data: result.data?.[0] ?? null }), maybeSingle: () => Promise.resolve({ ...result, data: result.data?.[0] ?? null }), then: (res: any, rej: any) => Promise.resolve(result).then(res, rej) }
        return ib
      },
    }
    return b
  }
  return { from, reads, inserted, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: G.__FI.authUser }, error: null }) } }
}

// ── seams: modules load from ROOT; Next-only specifiers and server actions are stubbed, except the ONE action file driven ───
const G = globalThis as any
G.__FI = { React: null as any, pathname: "/", db: null as any, authUser: null as any, actor: null as any, act: {} as Record<string, unknown>, seed: null as any,
  seatUsage: null as any, vendorSeats: {} as Record<string, unknown[]>, gate: null as any, payer: "your account", notified: [] as any[], adminCount: 2 }
G.__FI.db = fakeDb({})
const S = "globalThis.__FI"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": `export const usePathname = () => ${S}.pathname; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(to){ throw new Error('redirect ' + to) }; export function notFound(){ throw new Error('notFound') }`,
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.db }`,
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db }`,
  "@/lib/supabase/client": `export function createClient(){ return ${S}.db }`,
  "@/lib/identity/ensure-agent-context": "export async function ensureAgentContextInPlace(){ return null }",
}
/** A useState shim for client components that load in an effect: a test seeds the state the effect would have set, BY CALL
 *  ORDER, for one render. Every other hook is React's own. Unseeded, it is plain useState. */
const reactShim = (key: string) => `const G = globalThis; const R = G.__FI.React; export default R;
export const useEffect = R.useEffect, useTransition = R.useTransition, useMemo = R.useMemo, useCallback = R.useCallback, useRef = R.useRef, useId = R.useId, useContext = R.useContext, useReducer = R.useReducer, Fragment = R.Fragment, createElement = R.createElement;
export function useState(init) { const s = G.__FI.seed; if (s && s.key === ${JSON.stringify(key)}) { const k = s.i++; if (Object.prototype.hasOwnProperty.call(s.values, k)) return R.useState(s.values[k]) } return R.useState(init) }`
const SHIMMED = ["app/dashboard/admin/assignment-rules/page.tsx", "app/settings/users/brokerage-adoption-card.tsx", "app/settings/users/sso-connection-card.tsx"]
/** Stubs for ONE importer only (the page under test), so the module itself stays real for everything else. */
const PARENT_STUBS: Array<{ parent: string; spec: string; code: () => string }> = [
  { parent: "app/dashboard/admin/users/page.tsx", spec: "@/lib/kernel/seat-usage",
    code: () => `export * from ${JSON.stringify(alias("@/lib/kernel/seat-usage"))}; export async function resolveSeatUsage(){ return ${S}.seatUsage }` },
  { parent: "app/dashboard/admin/users/page.tsx", spec: "@/lib/kernel/lender-linkage",
    code: () => `export * from ${JSON.stringify(alias("@/lib/kernel/lender-linkage"))}; export async function vendorSeatsForUser(_c, id){ return ${S}.vendorSeats[id] ?? [] }` },
  { parent: "app/dashboard/coordinator/page.tsx", spec: "@/lib/identity", code: () => `export async function getAgentContext(){ return ${S}.actor }` },
  { parent: "app/dashboard/support/page.tsx", spec: "@/lib/auth/platform-guard", code: () => `export async function requirePlatformCapability(){ return ${S}.gate }` },
  { parent: "app/settings/users/page.tsx", spec: "@/lib/kernel/resolve-user-office", code: () => `export async function resolveSessionSeatWords(){ return { payer: ${S}.payer } }` },
  // the ONE action file driven (multi-persona.ts?drive): the admin-notification door is recorded, not resolved.
  { parent: "app/actions/multi-persona.ts?drive", spec: "@/lib/notifications/brokerage-admins",
    code: () => `export async function notifyBrokerageAdmins(svc, brokerageId, n){ ${S}.notified.push({ brokerageId, n }); await svc.from('notifications').insert([{ brokerage_id: brokerageId, type: n.type, entity_id: n.entityId ?? null, is_read: false }]); return ${S}.adminCount }` },
]
/** Every server action outside the driven file answers from __FI.act[name] when a test set it, else refuses. */
function actionStub(file: string | URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async (...a) => { const f = ${S}.act[${JSON.stringify(n)}]; return typeof f === "function" ? f(...a) : f !== undefined ? f : { ok: false, success: false, error: "guard stub" } }`).join("\n") || "export {}"
}
const ACTION_FILES = (path: string) => (path.startsWith(realUrl("app/actions/")) || path === realUrl("app/dashboard/settings/offices/actions.ts")) && /\.tsx?$/.test(path)
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
function alias(spec: string): string {
  const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
  return a ? pathToFileURL(a).href : realUrl(spec.slice(2))
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    const parent = String(ctx?.parentURL ?? "")
    for (const p of PARENT_STUBS) if (spec === p.spec && parent === realUrl(p.parent.split("?")[0]) + (p.parent.includes("?") ? `?${p.parent.split("?")[1]}` : "")) return { url: dataUrl(p.code()), shortCircuit: true }
    if (spec === "react" && SHIMMED.some((f) => parent === realUrl(f))) return { url: dataUrl(reactShim(parent)), shortCircuit: true }
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if (parent.startsWith("data:")) return r
    const url = String(r.url ?? "")
    const path = url.split("?")[0]
    if (ACTION_FILES(path) && !url.includes("?drive")) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string, query = ""): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p) + query) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/\s+/g, " ").trim()
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i

// ── fixture ids ────────────────────────────────────────────────────────────────────────────────────────────────────────
const B1 = "11111111-1111-4111-8111-111111111111", B2 = "22222222-2222-4222-8222-222222222222"
const U_OWN = "a0000000-0000-4000-8000-000000000001", U_AGENT = "a0000000-0000-4000-8000-000000000002", U_TC = "a0000000-0000-4000-8000-000000000003"
const U_CONTACT = "a0000000-0000-4000-8000-000000000004", U_VENDOR = "a0000000-0000-4000-8000-000000000005", U_TL = "a0000000-0000-4000-8000-000000000006"
const U_ADMIN = "a0000000-0000-4000-8000-000000000007", U_OTHER = "a0000000-0000-4000-8000-000000000008", U_BEN = "a0000000-0000-4000-8000-000000000009"
const U_SAM = "a0000000-0000-4000-8000-00000000000a", T1 = "c0000000-0000-4000-8000-000000000001"
const person = (id: string, first: string, last: string, user_type: string, extra: Row = {}): Row =>
  ({ id, first_name: first, last_name: last, email: `${first.toLowerCase()}@larkhaven.example`, user_type, status: "active", brokerage_id: B1, created_at: "2026-10-01T12:00:00Z", location_id: null, team_id: null, deleted_at: null, ...extra })

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__FI.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  /** An async server page: call it, then render what it returned. A redirect / throw is reported, never swallowed. */
  const renderPage = async (Page: any, props: any = {}): Promise<string> => { if (typeof Page !== "function") return "NOT LOADED"; try { return render(await Page(props)) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  const TRM = await load("lib/kernel/tier-role-matrix.ts")
  const label = (t: string) => (fn(TRM, "userTypeLabel") ? TRM.userTypeLabel(t) : t)

  // ═══ A. /dashboard/admin/users ═════════════════════════════════════════════════════════════════════════════════════
  section("A · User management (/dashboard/admin/users), driven on a fake database")
  {
    const users = [
      person(U_OWN, "Olivia", "Grant", "broker_owner"), person(U_AGENT, "Ava", "Cole", "agent"), person(U_TC, "Rae", "Quinn", "tc"),
      person(U_CONTACT, "Mia", "Hollis", "contact"), person(U_VENDOR, "Omar", "Reed", "vendor"),
      person(U_OTHER, "Zed", "Other", "broker", { brokerage_id: B2 }),
    ]
    const base = () => ({ users: users.map((u) => ({ ...u })), brokerages: [{ id: B1, name: "Larkhaven Realty Group", plan_tier: "brokerage", billing_metadata: null }],
      agents: [{ user_id: U_AGENT, brokerage_id: B1 }], transaction_coordinators: [] as Row[], locations: [], teams: [] })
    G.__FI.authUser = { id: U_OWN }
    G.__FI.seatUsage = { ok: true, seatCount: 2, seatHolderIds: [U_OWN, U_AGENT] }
    G.__FI.vendorSeats = { [U_VENDOR]: [{ vendorId: "v1", name: "Harborline Lending", email: null, brokerageId: B1, category: "lender" }] }
    const PAGE = await load("app/dashboard/admin/users/page.tsx")
    const drive = async (tables: Record<string, Row[]>, refuse: string[] = []) => { G.__FI.db = fakeDb(tables, new Set(refuse)); return renderPage(PAGE.default) }
    const html = await drive(base())
    const text = visible(html)
    check("A0 the page renders under react-dom/server with the tenant's people (every check below reads its real output)", text.includes("Ava Cole") && text.includes("Rae Quinn") && !text.includes("Zed Other"), PAGE.__err ?? html.slice(0, 300))
    check("A1 NEGATIVE (red at base) — no promise that a missing coordinator record is \"repaired on first login\" (nothing writes it on login)", !/first login/i.test(text), text.match(/.{0,80}first login.{0,40}/i)?.[0])
    check("A1 NEGATIVE (red at base) — the coordinator gap is named (\"Rae Quinn can't open the coordinator workspace\") with the roster page that closes it",
      /Rae Quinn can't open the coordinator workspace yet/.test(text) && /<a (?=[^>]*aria-label="Set up a coordinator profile for Rae Quinn")(?=[^>]*href="\/dashboard\/settings\/team\/tc")[^>]*>/.test(html), text.match(/.{0,60}coordinator.{0,60}/)?.[0])
    const withTc = base(); withTc.transaction_coordinators = [{ user_id: U_TC, brokerage_id: B1, id: "tc1", is_active: true }]
    const fixedText = visible(await drive(withTc))
    check("A1 POSITIVE CONTROL — once Rae Quinn's coordinator profile exists, no coordinator sentence and no setup button (the finder reads the row)",
      fixedText.includes("Rae Quinn") && !/coordinator workspace yet/.test(fixedText) && !/Set up coordinator profile/.test(fixedText))
    const RAW = /\b(broker_owner|broker_admin|team_lead|compliance_officer)\b|>\s*(agent|tc|contact|vendor)\s*</
    check("A2 NEGATIVE (red at base) — no raw role key prints; roles read as words, a vendor as its category",
      !RAW.test(html) && text.includes(label("broker_owner")) && text.includes(label("tc")) && /Vendor · Lender/.test(text), html.match(RAW)?.[0])
    check("A2 POSITIVE CONTROL — the raw-key finder sees a key in a specimen chip", RAW.test('<span class="x">broker_owner</span>') && RAW.test("<span>tc</span>"))
    const holds = (html.match(/>Holds a seat</g) ?? []).length
    const header = text.match(/(\d+) (?:of \d+ )?seats? (?:in use|used)/)
    check("A3 NEGATIVE (red at base) — the rows that say \"Holds a seat\" are exactly the header's seat count (one resolver, row by row)",
      !!header && holds === Number(header[1]) && holds === 2, { holds, header: header?.[0] })
    check("A3 …a contact and a vendor never hold a seat, and say why", /No seat · portal client/.test(text) && /No seat · vendor/.test(text))
    const refusedText = visible(await drive(base(), ["agents"]))
    check("A4 NEGATIVE (red at base) — a REFUSED setup read says it could not check, and flags NO account (base flagged every producer as missing a record)",
      /We couldn't check whether every account is fully set up/.test(refusedText) && !/Setup incomplete|Domain record missing/.test(refusedText), refusedText.match(/.{0,40}(Setup incomplete|Domain record missing|couldn't check).{0,40}/g))
    const agentGap = base(); agentGap.agents = []
    const gapText = visible(await drive(agentGap))
    check("A4 POSITIVE CONTROL — with the read succeeding and Ava's agents row missing, the same finder DOES see Ava flagged (either wording)",
      /Setup incomplete|Domain record missing/.test(gapText) && /Create agent record/.test(gapText), gapText.slice(0, 200))
    check("A5 every Edit button names its person (an icon-only button is not an action a screen reader can tell apart)", /aria-label="Edit Ava Cole"/.test(html), html.match(/aria-label="Edit[^"]*"/)?.[0])
    check("A6 NEGATIVE (red at base) — the page says WHOSE people these are (the tenant's name above the title)", /Larkhaven Realty Group User Management/.test(text), text.slice(0, 120))
    const sparse = base(); sparse.users = [person(U_OWN, "Olivia", "Grant", "broker_owner"), person(U_AGENT, "Ava", "Cole", "agent")]
    const sparseText = visible(await drive(sparse))
    check("A7 NEGATIVE (red at base) — a brand-new tenant (an owner and one agent) is told what to do next: \"Build your team\" names the missing helpers and offers Invite",
      /Build your team/.test(sparseText) && /a team lead, a transaction coordinator or a compliance officer/.test(sparseText) && (sparseText.match(/Invite User/g) ?? []).length >= 2, sparseText.slice(0, 400))
    check("A7 POSITIVE CONTROL — a tenant that already has a coordinator and five people is not told to build a team", !/Build your team/.test(text))
  }

  // ═══ B. /dashboard/coordinator ═════════════════════════════════════════════════════════════════════════════════════
  section("B · Coordinator home: the missing-profile and unreadable-profile states, and the ask-an-admin action")
  {
    const tables = () => ({
      users: [person(U_OWN, "Olivia", "Grant", "broker_owner"), person(U_ADMIN, "Marcus", "Bell", "broker_admin"), person(U_TC, "Rae", "Quinn", "tc"),
        person(U_OTHER, "Zed", "Other", "broker", { brokerage_id: B2 })],
      transaction_coordinators: [] as Row[], notifications: [] as Row[],
    })
    G.__FI.actor = { isAuthenticated: true, userId: U_TC, brokerageId: B1, userType: "tc", agentId: null }
    const PAGE = await load("app/dashboard/coordinator/page.tsx")
    const drive = async (t: Record<string, Row[]>, refuse: string[] = []) => { G.__FI.db = fakeDb(t, new Set(refuse)); return renderPage(PAGE.default, { searchParams: Promise.resolve({}) }) }
    const refusedHtml = await drive(tables(), ["transaction_coordinators"])
    const refused = visible(refusedHtml)
    check("B1 NEGATIVE (red at base) — a REFUSED coordinator-profile read says \"We couldn't load your coordinator profile\", never \"setup required\"",
      /We couldn't load your coordinator profile/.test(refused) && !/Setup Required|isn't set up yet/i.test(refused) && /href="\/dashboard\/coordinator"/.test(refusedHtml), PAGE.__err ?? refused.slice(0, 200))
    const missingHtml = await drive(tables())
    const missing = visible(missingHtml)
    const who = `Olivia Grant (${label("broker_owner")}) or Marcus Bell (${label("broker_admin")})`
    check(`B2 NEGATIVE (red at base) — the missing-profile card names who can fix it in this tenant ("${who}") and no one from another tenant`,
      missing.includes(who) && !missing.includes("Zed Other"), missing.slice(0, 300))
    // Wave 159 round QZ (lane SC): the pin moved — "open the active deals" (/dashboard/transactions) is no longer offered to a
    // coordinator with no profile, because deals are assigned to a coordinator PROFILE and that list had to be empty. The rule is
    // unchanged: every next step is real, and none loops back to /dashboard.
    check("B2 NEGATIVE (red at base) — its next steps are real: ask an admin (no Deals link while no deal can be assigned); no button loops back to /dashboard",
      /Ask an admin to set it up|Ask an admin/.test(missing) && !/href="\/dashboard\/transactions"/.test(missingHtml) && !/href="\/dashboard"/.test(missingHtml), missingHtml.match(/href="[^"]*"/g))
    G.__FI.actor = { isAuthenticated: true, userId: U_OWN, brokerageId: B1, userType: "broker_owner", agentId: null }
    const adminHtml = await drive(tables())
    check("B2 POSITIVE CONTROL — an admin viewer with no profile is sent to the coordinator roster (\"Set up a coordinator profile\")",
      /href="\/dashboard\/settings\/team\/tc"/.test(adminHtml) && !/Ask an admin/.test(visible(adminHtml)), visible(adminHtml).slice(0, 200))
    G.__FI.actor = { isAuthenticated: true, userId: U_TC, brokerageId: B1, userType: "tc", agentId: null }

    const MP = await load("app/actions/multi-persona.ts", "?drive")
    const ask = fn(MP, "requestCoordinatorProfileSetup")
    const run = async (t: Record<string, Row[]>, uid: string, refuse: string[] = []) => {
      G.__FI.db = fakeDb(t, new Set(refuse)); G.__FI.authUser = { id: uid }; G.__FI.notified = []
      try { return { r: await ask!(), notified: [...G.__FI.notified], db: G.__FI.db } } catch (e) { return { r: { threw: String(e) }, notified: [...G.__FI.notified], db: G.__FI.db } }
    }
    const t = tables()
    const first = ask ? await run(t, U_TC) : null
    check("B3 NEGATIVE (red at base) — a coordinator with no profile asks once: the tenant's admins are notified through notifyBrokerageAdmins, about THIS person, in the SESSION's tenant",
      !!first && first.r?.ok === true && first.r.notified === 2 && first.notified.length === 1 && first.notified[0].brokerageId === B1
        && first.notified[0].n.entityId === U_TC && /Rae Quinn needs a coordinator profile/.test(first.notified[0].n.title) && (ask?.length ?? 1) === 0,
      first ? { r: first.r, notified: first.notified } : absent("requestCoordinatorProfileSetup") + ` ${MP.__err ?? ""}`)
    const again = ask ? await run(t, U_TC) : null
    check("B3 …a second click while the first notice is unread sends nothing new (alreadyAsked)", again?.r?.ok === true && again.r.alreadyAsked === true && again.notified.length === 0, again?.r)
    const held = tables(); held.transaction_coordinators = [{ id: "tc1", user_id: U_TC, brokerage_id: B1, is_active: true }]
    const has = ask ? await run(held, U_TC) : null
    check("B3 …refused when the profile already exists (asked through the ONE coordinator crossing)", has?.r?.ok === false && has.notified.length === 0, has?.r)
    const notTc = ask ? await run(tables(), U_OWN) : null
    check("B3 …refused for anyone who is not a transaction coordinator", notTc?.r?.ok === false && notTc.notified.length === 0, notTc?.r)
    const blind = ask ? await run(tables(), U_TC, ["transaction_coordinators"]) : null
    check("B3 …a refused profile read refuses and sends nothing (fail closed)", blind?.r?.ok === false && blind.notified.length === 0, blind?.r)
    // QZ: the request leaves a receipt, and a DEACTIVATED profile is named as one (reactivate it), never "add them".
    const receipt = (first?.db.inserted ?? []).filter((x: any) => x.table === "agent_action_ledger").flatMap((x: any) => x.rows)
    check("B3 …the request leaves ONE action-ledger receipt (transaction.coordinator_profile.setup_requested) settled as executed, about this person",
      receipt.length === 1 && receipt[0].action === "transaction.coordinator_profile.setup_requested" && receipt[0].status === "executed" && receipt[0].subject_id === U_TC,
      receipt.map((r: any) => ({ action: r.action, status: r.status, subject: r.subject_id })))
    const off = tables(); off.transaction_coordinators = [{ id: "tc0", user_id: U_TC, brokerage_id: B1, is_active: false }]
    const offAsk = ask ? await run(off, U_TC) : null
    const offN = offAsk?.notified[0]?.n
    check("B3 …a coordinator whose profile is DEACTIVATED: the admins are told to REACTIVATE it, not to add a second profile",
      offAsk?.r?.ok === true && /deactivated/.test(String(offN?.title)) && /reactivate it/.test(String(offN?.body)) && !/add them/.test(String(offN?.body)), { r: offAsk?.r, n: offN })
    check("  POSITIVE CONTROL · the missing-profile notice (no roster row) still says \"add them\" and never \"reactivate\"",
      /add them/.test(String(first?.notified[0]?.n?.body)) && !/reactivate/.test(String(first?.notified[0]?.n?.body)))
    const noLedger = ask ? await run(tables(), U_TC, ["agent_action_ledger"]) : null
    check("B3 …the action ledger refusing the receipt sends NOTHING and says so (fail closed)",
      noLedger?.r?.ok === false && noLedger.notified.length === 0 && /could not be recorded/.test(String(noLedger?.r?.error)), noLedger?.r)
    const tcRead = first?.db.reads.find((x: any) => x.table === "transaction_coordinators")
    check("B3 …the profile check reads the SESSION's brokerage, not a value the caller supplied",
      !!tcRead && tcRead.filters.some(([op, c, v]: Op) => op === "eq" && c === "brokerage_id" && v === B1), tcRead?.filters)
  }

  // ═══ C. COMPLIANCE ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · Compliance: the brokerage's risk score, driven; nothing reviewed is not \"passing\"")
  {
    const now = new Date().toISOString()
    const flags = [...[1, 2, 3].map((i) => ({ id: `f${i}`, user_id: U_AGENT, brokerage_id: B1, detected_at: now })), ...[1, 2, 3, 4, 5].map((i) => ({ id: `g${i}`, user_id: "x", brokerage_id: B2, detected_at: now }))]
    const tables = (insights: Row[] = []) => ({
      users: [person("c0ffee00-0000-4000-8000-000000000001", "Cora", "Vance", "compliance_officer"), person(U_AGENT, "Ava", "Cole", "agent")],
      compliance_flags: flags, activities: [], conversation_insights: insights,
    })
    const OFFICER = "c0ffee00-0000-4000-8000-000000000001"
    const MP = await load("app/actions/multi-persona.ts", "?drive")
    const score = fn(MP, "calculateComplianceRiskScore")
    const run = async (t: Record<string, Row[]>, refuse: string[] = []) => { G.__FI.db = fakeDb(t, new Set(refuse)); G.__FI.authUser = { id: OFFICER }; try { return await score!(OFFICER) } catch (e) { return { threw: String(e) } } }
    const r = score ? await run(tables()) : null
    check("C1 NEGATIVE (red at base) — the officer's score counts the BROKERAGE's 3 flags (not the officer's own 0, not the other tenant's 5)",
      r?.violationsCount === 3, r ?? absent("calculateComplianceRiskScore"))
    check("C2 NEGATIVE (red at base) — with no analysed conversation the communication part is NOT MEASURED (null) and left out: overall 83, not a neutral-50 blend",
      r?.ok === true && r.commScore === null && r.overallScore === Math.round((70 * 0.4 + 100 * 0.3) / 0.7), r)
    const measured = score ? await run(tables([{ health_score: 0.9, brokerage_id: B1, created_at: now }, { health_score: 0.1, brokerage_id: B2, created_at: now }])) : null
    // (A measured reading is the other half of the same rule, so it is red at base too: base read the officer's own id.)
    check("C2 POSITIVE CONTROL (measured, so it counts) — with this brokerage's analysed conversation at 0.9 the part reads 90 and joins the total (85); the other tenant's 0.1 is not read",
      measured?.commScore === 90 && measured.overallScore === Math.round(70 * 0.4 + 100 * 0.3 + 90 * 0.3), measured)
    const blind = score ? await run(tables(), ["compliance_flags"]) : null
    check("C3 NEGATIVE (red at base) — a REFUSED flags read refuses (ok:false), never a perfect violation score", blind?.ok === false, blind)
    const flagRead = (G.__FI.db.reads as any[]).find((x) => x.table === "compliance_flags")
    check("C3 …the flags read is pinned to the session's brokerage", !!flagRead && flagRead.filters.some(([op, c, v]: Op) => op === "eq" && c === "brokerage_id" && v === B1), flagRead?.filters)
    const queue = fn(MP, "getComplianceOfficerDashboard")
    const q = async (refuse: string[]) => { G.__FI.db = fakeDb({ ...tables(), compliance_events: [{ id: "e1", allowed: false, brokerage_id: B1 }] }, new Set(refuse)); G.__FI.authUser = { id: OFFICER }; try { return await queue!() } catch (e) { return { threw: String(e) } } }
    const queueRefused = queue ? await q(["compliance_events"]) : null
    check("C7 NEGATIVE (red at base) — a REFUSED review-queue read carries an error (the page says \"Couldn't load the review queue\"), never two empty lists that read as \"All Caught Up\"",
      typeof queueRefused?.error === "string" && /could not be read/.test(queueRefused.error) && /Couldn&apos;t load the review queue/.test(code("app/dashboard/compliance/page.tsx")), queueRefused)
    const queueOk = queue ? await q([]) : null
    check("C7 POSITIVE CONTROL — a readable queue returns this brokerage's blocked event and no error", !queueOk?.error && queueOk?.pendingReviews?.length === 1, queueOk)
    const STRIP = await load("app/dashboard/compliance/components/os/compliance-command-strip.tsx")
    const strip = (p: any) => (STRIP.ComplianceCommandStrip ? visible(render(h(STRIP.ComplianceCommandStrip, p))) : `NOT LOADED ${STRIP.__err}`)
    const empty = strip({ pendingApprovalsCount: 0, criticalViolations: 0, complianceRate: null, totalCommunications: 0, blockingIssues: 0 })
    check("C4 NEGATIVE (red at base) — with NOTHING reviewed the strip says \"Nothing checked yet\" and \"Not measured\", never \"All Compliance Checks Passing\"",
      /Nothing checked yet/.test(empty) && /Not measured/.test(empty) && !/All Compliance Checks Passing|All Clear/.test(empty), empty.slice(0, 200))
    const clean = strip({ pendingApprovalsCount: 0, criticalViolations: 0, complianceRate: 100, totalCommunications: 40, blockingIssues: 0 })
    check("C4 POSITIVE CONTROL — with 40 reviewed and all compliant, the strip still says All Clear", /All Clear/.test(clean) && !/Nothing checked yet/.test(clean), clean.slice(0, 200))
    const page = code("app/dashboard/compliance/page.tsx")
    check("C5 the page asks for the brokerage's score with NO id argument, passes a null rate when nothing was reviewed, and prints \"Not measured\"",
      /calculateComplianceRiskScore\(\)/.test(page) && !/calculateComplianceRiskScore\(\s*user/.test(page) && /totalCommunications > 0\s*\?/.test(page) && /commScore === null \? "Not measured"/.test(page))
    const brief = code("lib/intelligence/user-type-briefs/tc-compliance-lender-vendor.ts")
    check("C6 NEGATIVE (red at base) — the compliance officer's quiet-day brief is about compliance, not an agent's \"growth work\"",
      !/growth work/.test(brief) && /"compliance officer":\s*"Quiet day — nothing is waiting on a compliance decision/.test(brief))
  }

  // ═══ D. SUPPORT ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · Platform support console, driven")
  {
    const PAGE = await load("app/dashboard/support/page.tsx")
    G.__FI.gate = { ok: true, userId: "staff-1", role: "support" }
    const directory = { ok: true, total: 2, healthCounts: { at_risk: 1, attention: 0, healthy: 1 }, rows: [
      { id: "b-larkhaven", name: "Larkhaven Realty Group", plan_tier: "multi_location", health: "at_risk", health_reasons: ["Payment past due"], team_member_count: 14, pending_invites: 2, open_incidents: 1 },
      { id: "b-bayhollow", name: "Bayhollow Homes", plan_tier: "team", health: "healthy", health_reasons: [], team_member_count: 4, pending_invites: 0, open_incidents: 0 },
    ] }
    const spendRow = { brokerageId: "b-larkhaven", name: "Larkhaven Realty Group", planTier: "multi_location", spent: 2500, budget: 4000, percent: 63, level: "ok" }
    const drive = async (spend: any) => { G.__FI.act = { listBrokeragesAction: directory, getPlatformVendorSpendOverview: spend, getPlatformVendorBreakdown: { ok: true, rows: [] } }; return renderPage(PAGE.default) }
    const failedHtml = await drive({ ok: false, error: "vendor_usage read refused" })
    const failed = visible(failedHtml)
    check("D1 NEGATIVE (red at base) — a FAILED spend read says \"Vendor spend could not be read\" and never \"within budget\" (fail closed)",
      /Vendor spend could not be read/.test(failed) && !/within (its vendor-spend )?budget/.test(failed), PAGE.__err ?? failed.slice(0, 300))
    const okHtml = await drive({ ok: true, rows: [spendRow] })
    const ok = visible(okHtml)
    check("D1 POSITIVE CONTROL — with the read succeeding and every brokerage under its limit, the same finder DOES see \"within budget\"", /within (its vendor-spend )?budget/.test(ok), ok.slice(0, 300))
    check("D2 NEGATIVE (red at base) — money is grouped (\"$2,500.00 of $4,000.00\"), not \"$2500.00\"", ok.includes("$2,500.00") && ok.includes("$4,000.00") && !ok.includes("$2500.00"), ok.match(/\$[\d,.]+/g)?.slice(0, 6))
    check("D3 NEGATIVE (red at base) — the console leads with the customers, most at risk first, each opening the audited tenant page",
      /Customers, most at risk first/.test(ok) && /href="\/dashboard\/superadmin\/brokerages\/b-larkhaven"/.test(okHtml) && ok.indexOf("Customers, most at risk first") < ok.indexOf("Vendor spend this month"), ok.slice(0, 300))
    const tierLabel = (TRM.TIER_LABELS ?? {}).multi_location ?? "Multi-Location"
    check(`D4 plans read as words ("${tierLabel}"), never the key; health is counted in the header`, ok.includes(tierLabel) && !/\bmulti_location\b/.test(ok) && /1 at risk · 0 need attention · 1 healthy/.test(ok))
    G.__FI.gate = { ok: false, userId: "u-agent", role: null }
    const refusedGate = visible(await drive({ ok: true, rows: [] }))
    check("D5 POSITIVE CONTROL — a non-staff session is refused in words and sees no customer", /platform (support )?staff/i.test(refusedGate) && !refusedGate.includes("Larkhaven"), refusedGate)
    G.__FI.act = {}
  }

  // ═══ E. ASSIGNMENT RULES ═══════════════════════════════════════════════════════════════════════════════════════════
  section("E · Assignment rules (the page loads in an effect; the loaded state is seeded through a useState shim and rendered)")
  {
    const PAGE = await load("app/dashboard/admin/assignment-rules/page.tsx")
    const KEY = realUrl("app/dashboard/admin/assignment-rules/page.tsx")
    const AG_NAMED = "e0000000-0000-4000-8000-000000000001", AG_UNNAMED = "e0000000-0000-4000-8000-000000000002"
    const agents = [{ id: AG_NAMED, team_id: null, full_name: "Dana Whitfield", users: null }, { id: AG_UNNAMED, team_id: null, full_name: null, users: null }]
    const rule = (over: Row) => ({ id: "r1", name: "Hot zillow leads", rule_type: "round_robin", conditions: {}, agent_ids: [AG_UNNAMED], team_id: null, priority: 10, is_active: true, times_triggered: 0, ...over })
    const seeded = (rules: Row[]) => { G.__FI.seed = { key: KEY, i: 0, values: { 0: rules, 1: agents, 2: B1, 3: false, 7: "brokerage" } }; const out = PAGE.default ? render(h(PAGE.default)) : `NOT LOADED ${PAGE.__err}`; G.__FI.seed = null; return out }
    const unnamedHtml = seeded([rule({})])
    const unnamed = visible(unnamedHtml)
    check("E0 the page renders in its loaded state (seeded), with the preview and the rules list", /Preview routing/.test(unnamed) && /Hot zillow leads/.test(unnamed), PAGE.__err ?? unnamed.slice(0, 200))
    check("E1 NEGATIVE (red at base) — a rule whose agent has no name prints NO id anywhere (preview, phone card, table): \"an unnamed agent\" / \"Unnamed agent\"",
      !UUID.test(unnamed) && !/\be0000000\b/.test(unnamed) && /an unnamed agent/.test(unnamed) && /Unnamed agent/.test(unnamed), unnamed.match(/.{0,40}e0000000.{0,20}/)?.[0])
    const named = visible(seeded([rule({ agent_ids: [AG_NAMED] })]))
    check("E1 POSITIVE CONTROL — a named agent prints by name in the preview (→ Dana Whitfield)", /→ Dana Whitfield/.test(named), named.match(/rule:.{0,80}/)?.[0])
    const manual = visible(seeded([rule({ rule_type: "manual", agent_ids: [AG_NAMED] })]))
    check("E2 NEGATIVE (red at base) — a matching MANUAL rule says the contact is held for a person, never an arrow to nothing",
      /held for a person to assign \(manual rule\)/.test(manual) && !/→\s*\(this exact matcher/.test(manual), manual.match(/rule:.{0,120}/)?.[0])
    const emptyHtml = seeded([])
    check("E3 NEGATIVE (red at base) — the empty state sits OUTSIDE the table (a sentence that wraps), with a button to add the first rule",
      // Pinned sentence updated by lane FQ5 (same assertion — the empty state is a wrapping sentence outside the table with an
      // add button): the step list is now DERIVED from the steps in force, so a non-solo tenant reads "steps 1, 4 and 5", not
      // the old "steps 1, 2, 4 and 5" beside a step 2 the page itself labels "skipped".
      /No rules yet, so every qualified contact follows steps 1, 4 and 5 in “How routing works” above/.test(visible(emptyHtml)) && !/<td[^>]*colSpan|<td[^>]*colspan/i.test(emptyHtml) && /\+ Add your first rule/.test(visible(emptyHtml)))
    check("E4 NEGATIVE (red at base) — below md each rule is a stacked card (Switch, Edit, Delete named); the nine-column table shows from md",
      /<ul class="divide-y md:hidden" aria-label="Assignment rules"/.test(unnamedHtml) && /<div class="hidden md:block"/.test(unnamedHtml) && /aria-label="Edit Hot zillow leads"/.test(unnamedHtml))
    check("E5 NEGATIVE (red at base) — the preview's fields hold no fake values (no 33133 / zillow / hot placeholders); source and urgency are choices; the tested contact is said",
      !/placeholder="(33133|zillow|hot)"/.test(emptyHtml) && /Testing a contact with score 75 · any ZIP · any source · any urgency/.test(visible(emptyHtml)))
    const src = code("app/dashboard/admin/assignment-rules/page.tsx")
    check("E6 NEGATIVE (red at base) — the copy says contacts and the lead desk (leads belong to the brokerage), no all-caps \"TEAM LEAD\", no \"No lead is ever left unrouted\"",
      /Unqualified leads stay with the brokerage&apos;s lead desk/.test(src) && !/TEAM LEAD/.test(src) && !/No lead is ever left unrouted/.test(src) && !/a\.id\.slice\(0, 8\)/.test(src))
    check("E6 POSITIVE CONTROL — the same finders see the old copy in a specimen", /TEAM LEAD/.test("then goes to the TEAM LEAD") && /a\.id\.slice\(0, 8\)/.test("|| a.id.slice(0, 8)"))
  }

  // ═══ F. SETTINGS → USERS ═══════════════════════════════════════════════════════════════════════════════════════════
  section("F · Settings → Business administration (/settings/users), driven")
  {
    const PAGE = await load("app/settings/users/page.tsx")
    const row = (userId: string, name: string, roles: string[], seatClass: string, over: Row = {}): Row => ({ userId, name, email: `${name.split(" ")[0].toLowerCase()}@larkhaven.example`,
      primaryRole: roles[0] ?? null, roles, state: "active", seatClass, countsTowardLimit: seatClass === "revenue", payer: seatClass === "revenue" ? "sponsored" : null, invite: null,
      deactivatedProducerStillSeated: false, locationId: null, teamId: null, ...over })
    const tenantRows = [row(U_OWN, "Olivia Grant", ["broker_owner"], "account"), row(U_TL, "Theo Lane", ["team_lead"], "revenue", { teamId: T1 }), row(U_AGENT, "Ava Cole", ["agent"], "revenue", { teamId: T1 }),
      row(U_BEN, "Ben Ruiz", ["agent"], "revenue"), row(U_VENDOR, "Omar Reed", ["vendor"], "partner"), row(U_CONTACT, "Mia Hollis", ["contact"], "none"),
      row(U_SAM, "Sam Park", ["agent"], "revenue", { state: "suspended", countsTowardLimit: false })]
    const ledger = (scope: "tenant" | "scoped", rows: Row[]) => ({ ok: true, scope, officeNames: {}, teamNames: { [T1]: "Harbor Team" }, ledger: { ok: true, tier: "multi_location", rows,
      revenueSeats: rows.filter((r) => r.countsTowardLimit).length, revenueActive: rows.filter((r) => r.countsTowardLimit).length, revenueInvited: 0, sponsoredSeats: rows.filter((r) => r.countsTowardLimit).length,
      accountHolderSeats: 1, staffSeats: 0, partners: rows.filter((r) => r.seatClass === "partner").length, notCounted: rows.filter((r) => !r.countsTowardLimit && r.state === "suspended").length,
      extraAssignmentsAbsorbed: 0, usageAgrees: true, usage: {} } })
    const billing = { ok: true, mode: "unknown", payerName: "Larkhaven Realty Group", tierLabel: "Multi-Location", status: "active", renewsOn: "2027-01-01T00:00:00Z", cancelAt: null, seatPackages: 0, extraSeats: 0,
      packageSize: null, packagePriceCents: null, packagesOnSale: false, seatLimit: null, seatsInUse: 4, capCents: null, canSetCap: false, invoices: [], receipts: [] }
    const board = { ok: true, aggregate: true, offices: [], teams: [], roles: [] }
    const tables = () => ({
      users: [person(U_OWN, "Olivia", "Grant", "broker_owner"), person(U_TL, "Theo", "Lane", "team_lead", { team_id: T1 }), person(U_AGENT, "Ava", "Cole", "agent", { team_id: T1 }),
        person(U_BEN, "Ben", "Ruiz", "agent"), person(U_VENDOR, "Omar", "Reed", "vendor"), person(U_CONTACT, "Mia", "Hollis", "contact"), person(U_SAM, "Sam", "Park", "agent", { status: "suspended" }),
        person("a0000000-0000-4000-8000-0000000000ff", "Lia", "Fenn", "agent")],
      brokerages: [{ id: B1, name: "Larkhaven Realty Group", plan_tier: "multi_location" }],
      user_role_assignments: [{ user_id: U_OWN, brokerage_id: B1 }],
    })
    G.__FI.payer = "Larkhaven Realty Group"
    const drive = async (viewer: string, led: any, refuse: string[] = []) => {
      G.__FI.db = fakeDb(tables(), new Set(refuse)); G.__FI.authUser = { id: viewer }
      G.__FI.act = { getSeatLedgerAction: led, getBillingAdminAction: billing, getResponsibilityBoardAction: board }
      const out = await renderPage(PAGE.default); G.__FI.act = {}; return out
    }
    // F1 — the error state.
    const errHtml = await drive(U_OWN, ledger("tenant", tenantRows), ["users"])
    const err = visible(errHtml)
    check("F1 NEGATIVE (red at base) — when the owner's own row cannot be READ, the page says \"We couldn't load your people and seats\" with Try again, never \"is not open to your role\"",
      /We couldn't load your people and seats right now/.test(err) && !/not open to your role/.test(err) && /href="\/settings\/users"/.test(errHtml) && /Larkhaven Realty Group/.test(err) && !/Omar Reed|Ava Cole/.test(err),
      PAGE.__err ?? err.slice(0, 300))
    G.__FI.db = fakeDb({ users: [person(U_AGENT, "Ava", "Cole", "agent")] }); G.__FI.authUser = { id: U_AGENT }
    const gated = visible(await renderPage(PAGE.default))
    // The role-gate words are the shared notice's (another lane's file; its wording moved between base and now), so the control
    // accepts either spelling of "this page is not for your role" — what it proves is that a READ non-admin role IS gated.
    check("F1 POSITIVE CONTROL — a role that was READ and is not on the admin roster (an agent) is gated by the role notice, and sees no roster",
      /Business administration (is not open to your role|is a brokerage-level surface)/.test(gated) && !/People and seats/.test(gated), gated.slice(0, 200))

    // F2 / F10 — the team lead.
    const tlHtml = await drive(U_TL, ledger("scoped", tenantRows.filter((r) => r.teamId === T1)))
    const tl = visible(tlHtml)
    check("F2 NEGATIVE (red at base) — a TEAM LEAD sees only their own team (Theo Lane, Ava Cole) — no other member of the tenant (Omar Reed, Ben Ruiz, Mia Hollis, Lia Fenn)",
      tl.includes("Theo Lane") && tl.includes("Ava Cole") && !/Omar Reed|Ben Ruiz|Mia Hollis|Lia Fenn|Sam Park/.test(tl), tl.match(/Omar Reed|Ben Ruiz|Mia Hollis|Lia Fenn|Sam Park/g))
    check("F2 …and is offered no role change or removal (those doors refuse a team lead), with the reason said",
      !/Change role|Remove access for/.test(tlHtml) && /You see the people in the offices and teams you lead/.test(tl))
    check("F10 NEGATIVE (red at base) — no tenant-wide card for a team lead (adopting a workspace, a departing agent's deals)", !/A departing agent/.test(tl) && !/Adopt an independent/.test(tl))
    const ownHtml = await drive(U_OWN, ledger("tenant", tenantRows))
    const own = visible(ownHtml)
    check("F10 POSITIVE CONTROL — the owner (whole-tenant view) does get the departing-agent card", /A departing agent/.test(own), own.slice(-300))
    check("F2 POSITIVE CONTROL — the same finder DOES see the rest of the tenant when the viewer is the owner (Omar Reed, Ben Ruiz)", own.includes("Omar Reed") && own.includes("Ben Ruiz"))
    check("F2 …the owner may change Ava Cole's role (a named button) but not their own",
      /aria-label="Change role for Ava Cole"/.test(ownHtml) && !/aria-label="Change role for Olivia Grant"/.test(ownHtml), ownHtml.match(/aria-label="Change role for [^"]*"/g))
    // F3 — one list.
    check("F3 NEGATIVE (red at base) — ONE people list: a single id=\"people\", no second \"People and roles\" list, each person listed once per layout",
      (ownHtml.match(/id="people"/g) ?? []).length === 1 && !/People and roles/.test(own) && (ownHtml.match(/>Omar Reed</g) ?? []).length === 2, { people: (ownHtml.match(/id="people"/g) ?? []).length, omar: (ownHtml.match(/>Omar Reed</g) ?? []).length })
    // F4 — Invite in the hero.
    const hero = ownHtml.match(/<header[\s\S]*?<\/header>/)?.[0] ?? ""
    check("F4 NEGATIVE (red at base) — \"Invite someone\" is the hero's primary action (inside the page header)", /Invite someone/.test(visible(hero)) && /Business administration/.test(visible(hero)), visible(hero).slice(0, 200))
    // F5 / F6 — seat words, the tile and the summary.
    const ownCards = ownHtml.match(/<ul class="divide-y divide-vip-sand lg:hidden" aria-label="People">[\s\S]*?<\/ul>/)?.[0] ?? ""
    const card = (name: string) => visible(ownCards.match(new RegExp(`<li[^>]*>(?:(?!<\\/li>)[\\s\\S])*${name}(?:(?!<\\/li>)[\\s\\S])*<\\/li>`))?.[0] ?? "")
    check("F5 NEGATIVE (red at base) — a client reads \"Client · portal access, no seat\", not \"Not counted\"; only the suspended person reads \"Not counted\"",
      /Client · portal access, no seat/.test(card("Mia Hollis")) && !/Not counted/.test(card("Mia Hollis")) && /Not counted · access removed/.test(card("Sam Park")), { mia: card("Mia Hollis"), sam: card("Sam Park") })
    const tile = own.match(/Not counted (\d+) Access removed/)
    const notCountedRows = (ownCards.match(/Not counted ·/g) ?? []).length
    check("F5 …the \"Not counted\" tile is the number of rows that say \"Not counted\"", !!tile && Number(tile[1]) === notCountedRows && notCountedRows === 1, { tile: tile?.[0], notCountedRows })
    check("F6 NEGATIVE (red at base) — the roster says who has access, by kind: \"6 people with access: 4 brokerage members, 1 partner, 1 client · 1 no longer active.\"",
      own.includes("6 people with access: 4 brokerage members, 1 partner, 1 client · 1 no longer active."), own.match(/\d+ people with access[^.]*\./)?.[0])
    check("F6 …a client and a partner are added up apart from the seats (\"Partners and clients 2\")", /Partners and clients 2 /.test(own))
    // F9 — card payments.
    check("F9 NEGATIVE (red at base) — the plan block says \"Card payments: Not set up yet\", never \"Off in this environment\"", /Card payments Not set up yet/.test(own) && !/Off in this environment/.test(own), own.match(/Card payments.{0,30}|Payment mode.{0,40}/)?.[0])
    const sparseRows = [tenantRows[0], tenantRows[2]]
    const sparseHtml = await drive(U_OWN, ledger("tenant", sparseRows))
    check("F12 NEGATIVE (red at base) — a workspace with only its owner and one agent leads with \"Add your team\" and the Invite someone button",
      /data-testid="add-your-team"/.test(sparseHtml) && /Add your team Invite agents, a transaction coordinator or a compliance officer/.test(visible(sparseHtml))
        && /Invite someone/.test(visible(sparseHtml.match(/<section[^>]*data-testid="add-your-team"[\s\S]*?<\/section>/)?.[0] ?? "")), visible(sparseHtml).slice(0, 300))
    check("F12 POSITIVE CONTROL — a staffed workspace (4 members) gets no \"Add your team\" banner", !/data-testid="add-your-team"/.test(ownHtml))
    check("F11 (holds at base too — kept) no raw id or role key prints anywhere on the owner's screen", !UUID.test(own) && !/\b(broker_owner|team_lead|multi_location)\b/.test(own), own.match(UUID)?.[0] ?? own.match(/\b(broker_owner|team_lead|multi_location)\b/)?.[0])

    // F7 — SSO: the customer reads one line; internals sit behind Technical details.
    const SSO = await load("app/settings/users/sso-connection-card.tsx")
    const ssoKey = realUrl("app/settings/users/sso-connection-card.tsx")
    const panel = (over: Row) => ({ tierAllowed: true, tierLabel: "Multi-Location", canManage: true, adminConfigured: false,
      unconfiguredNote: "SAML sign-in needs the Supabase project's Pro plan with the SAML add-on.", proofAvailable: false,
      proofUnavailableNote: "The owner has not applied the database update m1404 the domain proof needs.", demoWorkspace: false,
      acsUrl: "http://127.0.0.1:54321/auth/v1/sso/saml/acs", entityId: "http://127.0.0.1:54321/auth/v1/sso/saml/metadata", connection: null, ...over })
    const sso = (p: Row) => { G.__FI.seed = { key: ssoKey, i: 0, values: { 0: p } }; const out = SSO.SsoConnectionCard ? render(h(SSO.SsoConnectionCard)) : `NOT LOADED ${SSO.__err}`; G.__FI.seed = null; return out }
    const offHtml = sso(panel({}))
    const outside = visible(offHtml.replace(/<details[\s\S]*?<\/details>/g, ""))
    check("F7 NEGATIVE (red at base) — before SSO can run, the owner reads ONE plain line; no Supabase plan, database update or loopback URL is shown outside \"Technical details\"",
      /Single sign-on isn't available yet/.test(outside) && !/Supabase|m1404|database update|127\.0\.0\.1|Pro plan/.test(outside) && /<details[\s\S]*Technical details[\s\S]*127\.0\.0\.1[\s\S]*<\/details>/.test(offHtml),
      SSO.__err ?? outside.slice(0, 300))
    const liveHtml = sso(panel({ proofAvailable: true, adminConfigured: true, unconfiguredNote: null, proofUnavailableNote: null, acsUrl: "https://app.example.com/auth/v1/sso/saml/acs" }))
    check("F7 POSITIVE CONTROL — once SSO can run, the identity-provider values are shown in the open (the hiding is keyed to \"cannot run\", not to the values)",
      /Values for your identity provider/.test(visible(liveHtml)) && /app\.example\.com/.test(visible(liveHtml.replace(/<details[\s\S]*?<\/details>/g, ""))) && !/Single sign-on isn't available yet/.test(visible(liveHtml)))
    check("F7 NEGATIVE (red at base) — even once it runs, no line tells a customer about the platform's Supabase project or its plan", !/Supabase|Pro plan/.test(visible(liveHtml)), visible(liveHtml).match(/.{0,60}Supabase.{0,60}/)?.[0])
    // F8 — the adoption card speaks role words.
    const ADOPT = await load("app/settings/users/brokerage-adoption-card.tsx")
    const adoptKey = realUrl("app/settings/users/brokerage-adoption-card.tsx")
    G.__FI.seed = { key: adoptKey, i: 0, values: { 0: { canManage: true, planTier: "multi_location", roles: ["agent", "team_lead"], requests: [{ id: "q1", status: "requested", targetRole: "team_lead", reason: null,
      sourceBrokerageId: B2, targetBrokerageId: B1, sourceName: "Coastline Solo", targetName: "Larkhaven Realty Group", subjectEmail: "kim@coastline.example", createdAt: "2026-12-01T00:00:00Z",
      effectiveAt: null, completedAt: null, consentAt: null, pendingSteps: [], lastError: null, billingPending: false, ready: null, counts: {} }] } } }
    const adopt = ADOPT.BrokerageAdoptionCard ? render(h(ADOPT.BrokerageAdoptionCard)) : `NOT LOADED ${ADOPT.__err}`
    G.__FI.seed = null
    check(`F8 NEGATIVE (red at base) — the adoption card offers and lists seats in role words ("${label("team_lead")}"), never "team lead" / "team_lead"`,
      new RegExp(`<option value="team_lead"[^>]*>${label("team_lead")}</option>`).test(adopt) && visible(adopt).includes(`as ${label("team_lead")}`) && !/>team lead<|as team lead|team_lead</.test(adopt.replace(/value="team_lead"/g, "")),
      ADOPT.__err ?? adopt.match(/<option[^>]*>[^<]*<\/option>/g))
  }

  console.log(`\n${passed} passed, ${failed} failed · ${failed === 0 ? "WAVE159_FI_PASS" : "WAVE159_FI_FAIL"}${AT_BASE ? ` (ROOT=${ROOT})` : ""}`)
  console.log("BLIND SPOTS: rendered under react-dom/server — no browser, so widths (360/390/768/1440) are judged by their classes")
  console.log("  (md:hidden / lg:hidden card lists, sm:flex-row heroes), not by pixels; the assignment-rules page, the SSO card and the")
  console.log("  adoption card load in an effect, so their loaded state is SEEDED through a useState shim by call order and rendered")
  console.log("  (the effect itself is not run); server actions are stubbed except multi-persona.ts, which is driven on a fake database")
  console.log("  (filters applied: eq / gte / lte / in; or / not / is / order ignored); the seat ledger, billing and board doors are")
  console.log("  stubbed with fixtures (their own guards prove them); resolveSeatUsage and vendorSeatsForUser are stubbed for the admin")
  console.log("  users page only; the compliance page is read as stripped source for its wiring, its strip and its action are driven.")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed · WAVE159_FI_FAIL`); process.exit(1) })
