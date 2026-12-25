/**
 * scripts/wave159-sd-guard.ts (npm run test:wave159-sd)
 *
 * WAVE 159 ROUND QZ, screen pass 5 — FIX LANE SD. The independent reviewer's scores of the running app (score-S4 / S5 / S6:
 * settings-billing, admin-billing, superadmin-subscriptions, settings-users-teamlead, website-settings, onboarding,
 * telephone-settings, admin-phone-settings) named defects; this guard holds each fix to its RULE, rendered or called through
 * the real product code where it can be, read from comment-stripped source where it cannot (scripts/strip-comments.ts).
 *
 * Every NEGATIVE is red at base (the tree before this lane) and green on the branch; every POSITIVE CONTROL holds on both and
 * proves the finder still sees the defect it was written for.
 *
 * On the branch:  npx tsx scripts/wave159-sd-guard.ts
 * At base:        W159SD_ROOT=<base tree> npx tsx scripts/wave159-sd-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { blankComments } from "./strip-comments"

const ROOT = process.env.W159SD_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  PASS  ${name}`) }
  else { failed++; console.log(`  FAIL  ${name}${detail === undefined ? "" : `\n        ${JSON.stringify(detail)?.slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const quiet = async <T,>(f: () => Promise<T> | T): Promise<any> => {
  const e = console.error, w = console.warn
  console.error = () => {}; console.warn = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e; console.warn = w }
}

// ── the fake database ─────────────────────────────────────────────────────────────────────────────────────────────────
type Tables = Record<string, any[]>
function fakeDb(tables: Tables, opts: { refuse?: string[]; user?: any } = {}) {
  const refuse = new Set(opts.refuse ?? [])
  const from = (table: string) => {
    const ops: any[] = []
    let single: "single" | "maybe" | null = null, head = false, write = false
    const exec = () => {
      if (refuse.has(table)) return { data: null, error: { message: `permission denied for table ${table}`, code: "42501" }, count: null }
      if (write) return { data: null, error: null, count: null }
      let rows = (tables[table] ?? []).map((r) => ({ ...r }))
      for (const [op, col, a] of ops) {
        if (op === "eq") rows = rows.filter((r) => r[col] === a)
        else if (op === "neq") rows = rows.filter((r) => r[col] !== a)
        else if (op === "in") rows = rows.filter((r) => (a as any[]).includes(r[col]))
        else if (op === "is") rows = rows.filter((r) => (r[col] ?? null) === a)
      }
      const lim = ops.find((o) => o[0] === "limit")
      if (lim) rows = rows.slice(0, lim[1])
      if (head) return { data: null, error: null, count: rows.length }
      if (single === "maybe") return rows.length > 1 ? { data: null, error: { message: "multiple rows", code: "PGRST116" } } : { data: rows[0] ?? null, error: null }
      if (single === "single") return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { message: "not one row", code: "PGRST116" } }
      return { data: rows, error: null, count: rows.length }
    }
    const b: any = new Proxy({}, {
      get(_t, prop: string) {
        if (prop === "then") return (res: any, rej: any) => Promise.resolve().then(exec).then(res, rej)
        if (prop === "maybeSingle") return () => { single = "maybe"; return b }
        if (prop === "single") return () => { single = "single"; return b }
        return (...args: any[]) => {
          ops.push([prop, ...args])
          if (prop === "select" && args[1]?.head) head = true
          if (["insert", "update", "upsert", "delete"].includes(prop)) write = true
          return b
        }
      },
    })
    return b
  }
  return { from, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: opts.user ?? null }, error: null }) } }
}

// ── seams (installed BEFORE any product module loads) ──────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__SD = { React: null as any, db: null as any }
const S = "globalThis.__SD"
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const SREF = (name: string, body: string) =>
  `export const ${name} = Object.assign(${body}, { $$typeof: Symbol.for("react.server.reference"), $$id: "guard#${name}" })`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db }`,
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.db } export async function createServerClient(){ return ${S}.db }`,
  "@/lib/supabase/client": `export function createClient(){ return ${S}.db }`,
  "next/headers": `export async function headers(){ return new Map() } export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){} } }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export function unstable_cache(f){ return f }",
  "next/navigation": `export function redirect(u){ const e = new Error("NEXT_REDIRECT " + u); e.digest = "NEXT_REDIRECT;" + u; throw e } export function notFound(){ throw new Error("NEXT_NOT_FOUND") } export function useRouter(){ return { push(){}, replace(){}, refresh(){}, back(){} } } export function usePathname(){ return "/" } export function useSearchParams(){ return new URLSearchParams() }`,
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
}
const ACTIONS_DIR = pathToFileURL(join(ROOT, "app/actions/")).href
function actionStub(file: URL): string {
  const src = readFileSync(file, "utf8")
  const names = new Set<string>()
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => SREF(n, `async () => ({ ok: false, success: false, error: "guard stub" })`)).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    let target = spec
    if (spec.startsWith("@/components/")) { const a = aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`); if (a) target = pathToFileURL(a).href }
    else if (spec.startsWith("@/")) { const a = aliasPath(spec.slice(2)); if (a) target = pathToFileURL(a).href }
    const r = next(target, ctx)
    const path = String(r?.url ?? "").split("?")[0]
    if (path.startsWith(ACTIONS_DIR) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
globalThis.fetch = (async (u: unknown) => { throw new Error(`network refused in proof: ${String(u).slice(0, 80)}`) }) as typeof fetch
const load = async (p: string): Promise<any> => {
  if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }
  try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } }
}
const raw = (p: string) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), "utf8") : "")
/** Comment-blanked source: a tombstone naming the old shape is not a call site (CLAUDE.md §2). Strings are kept — the copy IS
 *  what several checks judge. */
const code = (p: string) => blankComments(raw(p))
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim()
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const count = (s: string, re: RegExp) => (s.match(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g")) ?? []).length

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const B1 = id(1), U_OWN = id(11), U_A1 = id(12), U_A2 = id(13), A1 = id(21), A2 = id(22)

async function main() {
  console.log(`WAVE 159 ROUND QZ — FIX LANE SD GUARD  root: ${AT_BASE ? ROOT : "worktree"}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__SD.React = React
  G.React = React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }

  // ═══ A. TELEPHONE SETTINGS ════════════════════════════════════════════════════════════════════════════════════════════
  section("A · telephone-settings: plain words for the Twilio Connect step, no setup text to end users")
  {
    const DEV = /TWILIO_[A-Z_]{3,}|\/api\/[a-z]/
    check("A0 POSITIVE CONTROL — the developer-text finder sees an env-var name and an API route",
      DEV.test("set TWILIO_CONNECT_APP_SID in the project") && DEV.test("Authorize URL /api/webhooks/twilio-connect") && !DEV.test("The platform still has to finish connecting Twilio"))
    const TT = await load("lib/voice/twilio-tenancy.ts")
    const msg: string = typeof TT.TWILIO_CONNECT_NOT_SET_UP === "string" ? TT.TWILIO_CONNECT_NOT_SET_UP : `NOT LOADED ${TT.__err ?? ""}`
    check("A1 NEGATIVE (red at base: the not-set-up message printed the Authorize/Deauthorize routes and the env var to set) — no env-var name, no route",
      !DEV.test(msg) && !/NOT LOADED/.test(msg), msg)
    // PIN MOVED (wave 159 round QZ, lane WE): "what works until then" was "the brokerage's platform-managed number" — a number the
    // brokerage may not have (the review: the screen said that beside "0 of 100 included numbers in use"). Same rule — it says
    // who acts and what calls and texts go out on until then — asserted on the brokerage's own numbers, with no claim one exists.
    check("A2 NEGATIVE (red at base) — it says who acts (the platform finishes connecting Twilio) and what works until then (calls and texts go out on the brokerage's own numbers)",
      /platform still has to finish connecting Twilio/.test(msg) && /\bcalls and texts\b[^.]*\bbrokerage's own numbers\b/.test(msg) && !/use the brokerage's platform-managed number/.test(msg), msg)
    check("A3 owner ruling — Twilio Connect is never called unavailable", !/isn't available|not available|unavailable/i.test(msg), msg)
    const byo = code("app/dashboard/admin/phone-settings/twilio-byo-card.tsx")
    check("A4 POSITIVE CONTROL — the Connect door is still offered (the card still renders a Connect action)", /Connect/.test(byo) && byo.length > 0)
    // PIN MOVED (wave 159 round QZ, lane WE): the fallback is named as the brokerage's own numbers, not "the platform-managed
    // number" (which claimed one). Same rule — the not-set-up outcome says who acts and names the fallback.
    check("A5 NEGATIVE (red at base: the outcome said nothing was connected with no fallback) — the not-set-up outcome names the fallback (the brokerage's own numbers)",
      /not_set_up:\s*"[^"]*platform still has to finish connecting Twilio[^"]*\b[Cc]alls and texts\b[^"]*\bbrokerage's own numbers\b/.test(byo), byo.slice(byo.indexOf("not_set_up"), byo.indexOf("not_set_up") + 240))
    const phone = code("app/settings/phone/page.tsx")
    check("A6 NEGATIVE (red at base: Telnyx/Bandwidth fields sat open beside the Twilio card) — other text providers sit behind one disclosure",
      /<details[\s\S]{0,400}Other text providers — Telnyx or Bandwidth/.test(phone), phone.slice(phone.indexOf("PhoneConnectForm") - 300, phone.indexOf("PhoneConnectForm") + 100))
    const vt = code("app/actions/voice-tenancy.ts")
    check("A7 NEGATIVE (red at base: \"Who can use it: Only you\" read \"You\") — the agent's own account is named as such",
      /label: "Your own account"/.test(vt) && !/label: "You",/.test(vt))
  }

  // ═══ B. ADMIN PHONE SETTINGS ══════════════════════════════════════════════════════════════════════════════════════════
  section("B · admin-phone-settings: one card for getting a number, truthful texts line, plain wording")
  {
    const cl = code("app/dashboard/admin/phone-settings/phone-settings-client.tsx")
    const card = code("app/dashboard/admin/phone-settings/pick-or-port-card.tsx")
    const page = code("app/dashboard/admin/phone-settings/page.tsx")
    check("B0 POSITIVE CONTROL — the second-card finder sees a CardTitle reading Add a Number", /<CardTitle[^>]*>\s*(?:<[^>]+>\s*)*Add a Number/.test(`<CardTitle className="x"><Plus />Add a Number</CardTitle>`))
    check("B1 NEGATIVE (red at base: \"Pick or port\" and a separate \"Add a Number\" card, three controls for one action) — the number search lives INSIDE the step-1 card",
      !/<CardTitle[^>]*>\s*(?:<[^>]+>\s*)*Add a Number/.test(cl) && /<PickOrPortCard agents=\{portInAgents\} pickPanel=\{numberSearch\} \/>/.test(cl) && /\{pickPanel\}/.test(card) && !/getElementById/.test(card),
      { addCard: /Add a Number/.test(cl), pickPanel: /\{pickPanel\}/.test(card) })
    check("B2 NEGATIVE (red at base: \"8 texts used\" with no number and no explanation) — the texts meter says where its count comes from",
      /data-testid="phone-meter-texts-source"/.test(page) && /Texts are counted from your inbox: every text sent or received at the brokerage this month, on any line\./.test(page)
        && /no number of its own yet/.test(page))
    check("B3 the texts line is never zeroed or relabelled as the platform line", !/sent from the platform-managed line/.test(page) && !/texts\s*=\s*0/.test(page))
    const a2p = code("lib/voice/a2p-registration.ts")
    // PIN MOVED (wave 159 round QZ, lane WI) — same rule, plain words; "port" is now "move", the one verb.
    check("B4 NEGATIVE (red at base: \"provision or port one first\") — plain words", !/provision or port one first/.test(a2p) && /buy a number or move yours here first/.test(a2p))
    check("B5 NEGATIVE (red at base: \"multi location plan\") — the plan is named with the canonical tier label",
      /TIER_LABELS\[/.test(page) && !/tier\.replace\("_", " "\)/.test(page))
    check("B6 NEGATIVE (red at base: a duplicate-key console error from the keyless advanced children) — each advanced child carries a key",
      /key="byo-twilio"/.test(page) && /key="twilio-connect"/.test(page) && /key="agent-port-in"/.test(page))
  }

  // ═══ C. ONBOARDING ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · onboarding: agents without a record are named, the progress door is offered once")
  {
    const mod = await load("app/dashboard/onboarding/page.tsx")
    const world = (extra: Tables = {}) => fakeDb({
      users: [
        { id: U_OWN, brokerage_id: B1, user_type: "broker_owner", first_name: "Dana", last_name: "Whitfield", email: "dana@example.test" },
        { id: U_A1, brokerage_id: B1, user_type: "agent", first_name: "Jordan", last_name: "Reyes", email: "jordan@example.test" },
        { id: U_A2, brokerage_id: B1, user_type: "agent", first_name: "Priya", last_name: "Shah", email: "priya@example.test" },
      ],
      brokerages: [{ id: B1, name: "Larkhaven Realty" }],
      agents: [{ id: A1, user_id: U_A1, brokerage_id: B1, created_at: "2026-11-01" }, { id: A2, user_id: U_A2, brokerage_id: B1, created_at: "2026-11-02" }],
      agent_onboarding: [],
      ...extra,
    }, { user: { id: U_OWN, email: "dana@example.test" } })
    const run = async (db: any) => {
      G.__SD.db = db
      const el = await quiet(() => mod.default?.({ searchParams: Promise.resolve({}), params: Promise.resolve({}) }))
      return el?.__threw ? `THREW ${el.__threw}` : visible(await quiet(() => render(h("main", null, el))))
    }
    const none = mod.default ? await run(world()) : absent("onboarding page")
    check("C1 NEGATIVE (red at base: \"none of the 7 agents has a record\", no agent named) — each agent without a record is named, with \"No record yet\"",
      /Jordan Reyes/.test(none) && /Priya Shah/.test(none) && count(none, /No record yet/) === 2, none.slice(0, 600))
    // PIN MOVED (wave 159 round QZ, lane TF): the door's label is now "Open detailed progress" (a secondary button — each row of the
    // roster opens its own agent). The rule held is unchanged: the progress door appears ONCE, and the old label is gone.
    check("C2 NEGATIVE (red at base: \"See agent onboarding progress\" twice) — the progress door appears once",
      count(none, /Open detailed progress/) === 1 && !/See agent onboarding progress/.test(none) && !/Open the full onboarding table/.test(none), none.slice(0, 400))
    check("C3 the no-record state says where a record comes from (the seat invite, or the agent's first visit) — no claim that one exists",
      /A record starts when an agent is invited to a seat, or when they first open their onboarding/.test(none), none.slice(0, 400))
    const some = mod.default ? await run(world({ agent_onboarding: [{ id: id(701), agent_id: A1, user_id: U_A1, brokerage_id: B1, status: "in_progress", completion_percentage: 40, current_day: 3, start_date: "2026-11-01", certified_at: null }] })) : ""
    check("C4 POSITIVE CONTROL — with a record, the roster shows that agent's progress (the finder is not blind to rows)", /Jordan Reyes/.test(some) && /40% complete/.test(some), some.slice(0, 400))
    const fx = await load("scripts/preview/fixtures.ts")
    const db = typeof fx.buildFixtures === "function" ? await quiet(() => fx.buildFixtures()) : null
    const agents: any[] = db?.agents ?? [], recs: any[] = db?.agent_onboarding ?? []
    check("C5 NEGATIVE / FIXTURE (red at base: 7 agents and no record — impossible, the seat invite writes one, lib/kernel/users.ts) — every fixture agent has an onboarding record",
      agents.length > 0 && agents.every((a) => recs.some((r) => r.agent_id === a.id)), { agents: agents.length, records: recs.length })
  }

  // ═══ D. ADMIN BILLING ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · admin-billing: one allowance source, one billing route, the item that needs a person first")
  {
    const ML = await load("lib/usage/metric-labels.ts")
    const piv = ML.planIncludesView
    const none = piv ? piv("Multi-Location", []) : null, unread = piv ? piv("Multi-Location", null) : null
    const listed = piv ? piv("Multi-Location", [{ metric: "ai_tokens_monthly", limit_value: 500000 }, { metric: "contacts_count", limit_value: 5000 }, { metric: "video_minutes", limit_value: -1 }]) : null
    check("D1 NEGATIVE (red at base: \"What your plan includes\" promised AI, video, contacts and deals beside \"No plan limits are on record\") — no rows on record says so and lists nothing",
      none?.state === "none" && none.lines.length === 0 && /No allowances are on record for the Multi-Location plan/.test(none.text), none ?? absent("planIncludesView"))
    const ROWS = [{ metric: "ai_tokens_monthly", limit_value: 500000 }, { metric: "contacts_count", limit_value: 5000 }, { metric: "video_minutes", limit_value: -1 }]
    const canon = typeof ML.planCardAllowances === "function" && typeof ML.allowanceLine === "function" ? ML.planCardAllowances(ROWS).map(ML.allowanceLine) : null
    check("D2 POSITIVE CONTROL — the canonical allowance lines (planCardAllowances, on both trees) list rows on record, so \"none\" below is not a blind reader",
      !!canon && canon.length === 3 && canon.some((l: string) => /Unlimited/.test(l)), canon ?? "planCardAllowances did not load")
    check("D2b NEGATIVE (red at base: no reader) — the card's view lists exactly those canonical lines", listed?.state === "listed" && JSON.stringify(listed.lines) === JSON.stringify(canon), listed ?? absent("planIncludesView"))
    check("D3 a refused read is said as one, never as \"none on record\"", unread?.state === "unread" && /could not be read/.test(unread.text), unread)
    const page = code("app/dashboard/admin/billing/page.tsx")
    check("D4 NEGATIVE (red at base) — the card reads plan_limits through planIncludesView, the fixed promise is gone",
      /\.from\("plan_limits"\)/.test(page) && /planIncludesView\(/.test(page) && !/AI, video, contacts and deals/.test(page))
    check("D5 NEGATIVE (red at base: \"Manage billing\" and \"Plan details, invoices and plan changes\" — two routes to one place) — the header carries no portal button; /settings/billing does",
      !/<ManageBillingButton/.test(page) && /<ManageBillingButton \/>/.test(code("app/settings/billing/page.tsx")))
    check("D6 NEGATIVE (red at base: the right column blank from ~640px at 1440) — the offices card sits in the right column, after the projection",
      page.lastIndexOf("<OfficeBillingPanel") > page.indexOf("<OverageCalculator") && page.indexOf("<OverageCalculator") > page.indexOf("What your plan includes")
        && page.indexOf("What your plan includes") > page.indexOf("lg:col-span-2") && page.indexOf("lg:col-span-2") > 0,
      { office: page.lastIndexOf("<OfficeBillingPanel"), overage: page.indexOf("<OverageCalculator"), rail: page.indexOf("What your plan includes") })
    const seat = code("app/dashboard/admin/billing/seat-door-card.tsx")
    check("D7 NEGATIVE (red at base: \"Cedar Hills Office — no managing broker assigned\" at the bottom, under the rules) — an office without a managing broker is named first; the rules fold",
      /data-seat-door="needs-you"/.test(seat) && seat.indexOf('data-seat-door="needs-you"') < seat.indexOf("Managing broker per office</") && /<details[\s\S]{0,200}How revenue seats are counted/.test(seat),
      { needsYou: seat.indexOf('data-seat-door="needs-you"'), block: seat.indexOf("Managing broker per office</") })
    // The projection decides "no plan limits" on the same plan_limits rows.
    const KB = await load("lib/kernel/billing.ts")
    const calc = KB.calculateOverageExposure
    const sub = { subscriptions: [{ id: id(301), brokerage_id: B1, tier_id: id(401), status: "active" }], brokerages: [{ id: B1, plan_tier: "multi_location" }], billing_usage: [] }
    G.__SD.db = fakeDb({ ...sub, subscription_tiers: [], plan_limits: [{ id: id(501), plan_tier: "multi_location", metric: "video_minutes", limit_value: 300 }] })
    const withRows = calc ? await quiet(() => calc({ brokerageId: B1, projectionDays: 30 })) : absent("calculateOverageExposure")
    check("D8 NEGATIVE (red at base: no subscription_tiers row read as \"no plan limits\" while plan_limits held the plan's rows) — rows on record are not \"no plan limits\"",
      withRows?.unavailable !== "no_plan_limits" && withRows?.error !== "Tier limits not found" && !withRows?.__err, withRows)
    G.__SD.db = fakeDb({ ...sub, subscription_tiers: [{ id: id(401), features: { limits: {} } }], plan_limits: [] })
    const noRows = calc ? await quiet(() => calc({ brokerageId: B1, projectionDays: 30 })) : absent("calculateOverageExposure")
    check("D9 NEGATIVE (red at base: a tier row with no plan_limits projected as if limits existed) — no plan_limits rows IS \"no plan limits\"",
      noRows?.unavailable === "no_plan_limits", noRows)
    G.__SD.db = fakeDb({ ...sub, subscriptions: [] })
    const noSub = calc ? await quiet(() => calc({ brokerageId: B1, projectionDays: 30 })) : null
    check("D10 POSITIVE CONTROL — no subscription is still \"no_subscription\" (the reader is reached)", noSub?.unavailable === "no_subscription", noSub)
  }

  // ═══ E. SUPERADMIN SUBSCRIPTIONS ══════════════════════════════════════════════════════════════════════════════════════
  section("E · superadmin-subscriptions: no empty state that contradicts a count, no rate without a denominator")
  {
    const SO = await load("lib/platform/subscription-oversight.ts")
    const ORDER = ["past_due", "trial_expiring", "renewal_due", "no_subscription", "trialing", "active", "cancelled"]
    const counts = { past_due: 0, trial_expiring: 0, renewal_due: 2, no_subscription: 0, trialing: 0, active: 0, cancelled: 0 }
    const named: string[] | null = SO.emptyStatesToName ? SO.emptyStatesToName(counts, ORDER) : null
    const named2: string[] | null = SO.emptyStatesToName ? SO.emptyStatesToName({ ...counts, renewal_due: 0 }, ORDER) : null
    check("E1 NEGATIVE (red at base: \"None in these states: … Active …\" under \"2 active\") — a renewal-due subscription keeps Active off the empty list, and an empty Active with nothing renewal-due is still named",
      !!named && !named.includes("active") && named.includes("past_due") && !!named2 && named2.includes("active"), { named: named ?? absent("emptyStatesToName"), named2 })
    const row = (state: string) => ({ brokerageId: B1, name: "x", tier: "brokerage", state, mrrCents: 0, daysToTrialEnd: null, daysToRenewal: 3, attention: false, reason: "" })
    const sum = typeof SO.summarizeOversight === "function" ? await quiet(() => SO.summarizeOversight([row("renewal_due"), row("renewal_due")])) : null
    check("E2 POSITIVE CONTROL — the defect's precondition is real on both trees: two active subscriptions near renewal count as renewal_due, active reads 0",
      sum?.counts?.renewal_due === 2 && sum?.counts?.active === 0, sum?.counts ?? sum)
    const RA = await load("lib/platform/revenue-analytics.ts")
    const now = new Date("2026-12-14T00:00:00Z")
    const r = RA.rollupRevenueAnalytics ? RA.rollupRevenueAnalytics([], [{ status: "active", cancelled_at: null }, { status: "active", cancelled_at: null }], 6, now) : null
    check("E3 NEGATIVE (red at base: \"No change month over month\" over six months that collected nothing) — month-over-month is not measured without a prior month",
      r?.momMeasured === false, r)
    const e = RA.rollupRevenueAnalytics ? RA.rollupRevenueAnalytics([], [], 6, now) : null
    check("E4 NEGATIVE (red at base: \"0.0% churn\" from 0 of 0) — churn is not measured with no subscriptions; with two active it is", e?.churnMeasured === false && r?.churnMeasured === true, { e, r })
    const r2 = RA.rollupRevenueAnalytics ? RA.rollupRevenueAnalytics([{ amount_cents: 100, status: "paid", paid_at: "2026-11-05", invoice_date: null }, { amount_cents: 200, status: "paid", paid_at: "2026-12-05", invoice_date: null }], [], 6, now) : null
    check("E5 POSITIVE CONTROL — with a paid prior month, growth is computed (100%) and not withheld", r2?.momMeasured !== false && Math.round(r2?.momGrowth * 100) === 100, r2)
    const refusedSvc = { from: () => { const q: any = { select: () => q, gte: () => q, limit: () => Promise.resolve({ data: null, error: { message: "permission denied" } }) }; return q } }
    const lr = RA.loadRevenueAnalytics ? await quiet(() => RA.loadRevenueAnalytics(refusedSvc, 6, now)) : null
    check("E6 NEGATIVE (red at base: a refused read rolled up as $0 and 0.0% churn) — a refused read throws (the console then shows no trend)", !!lr?.__threw, lr)
    const page = code("app/dashboard/superadmin/subscriptions/page.tsx")
    check("E7 NEGATIVE (red at base) — the page reads the measured flags and the empty-list helper, and renewal-due names its stored state",
      /revenue\.momMeasured/.test(page) && /revenue\.churnMeasured/.test(page) && /emptyStatesToName\(/.test(page) && !/renewal_due: "Renewal due"/.test(page))
    const nav = code("app/config/navigation-config.ts")
    check("E8 NEGATIVE (red at base: nav \"Billing Administration\" over an H1 \"Subscriptions — every tenant\") — one name for the page",
      /label: 'Subscriptions', href: '\/dashboard\/superadmin\/subscriptions'/.test(nav) && !/Billing Administration/.test(nav))
  }

  // ═══ F. SETTINGS BILLING ══════════════════════════════════════════════════════════════════════════════════════════════
  section("F · settings-billing: nothing truncates or overflows at 360–768")
  {
    const inv = code("app/settings/billing/invoice-history-table.tsx")
    check("F1 NEGATIVE (red at base: the year filter squeezed to \"All yea\") — the header wraps and the filter never shrinks",
      /flex flex-wrap items-start justify-between/.test(inv) && /SelectTrigger className="[^"]*shrink-0/.test(inv))
    const cp = code("app/settings/billing/current-plan-card.tsx")
    check("F2 NEGATIVE (red at base: \"Contact us to change your plan\" ran past the card at 360) — the button may wrap and takes the width on a phone",
      /className="[^"]*whitespace-normal[^"]*w-full|className="[^"]*w-full[^"]*whitespace-normal/.test(cp) && /Contact us to/.test(cp))
    const us = code("app/settings/billing/usage-section.tsx")
    check("F3 NEGATIVE (red at base: one usage row squeezed into half the card) — the grid splits only when there are two rows or more",
      /rows\.length > 1 \? "lg:grid-cols-2"/.test(us) && !/"grid gap-6 md:grid-cols-2"/.test(us))
  }

  // ═══ G. SETTINGS USERS (TEAM LEAD) ════════════════════════════════════════════════════════════════════════════════════
  section("G · settings-users-teamlead: the role cards offer only what this viewer can do")
  {
    const UM = await load("app/settings/users/users-management-client.tsx")
    const board = { ok: true, aggregate: false, offices: [], teams: [{ id: id(601), name: "Harbor Team" }],
      roles: [{ role: "broker_admin", eligible: [], holders: [] }] }
    const billing = { ok: false, error: "withheld", payerName: null, seatLimit: null, seatsInUse: null, invoices: [], receipts: [], invoicesWithheld: true }
    const ledger = (scope: "tenant" | "scoped") => ({ ok: true, scope, ledger: null, officeNames: {}, teamNames: {} })
    const hub = (scope: "tenant" | "scoped") => UM.BusinessAdminHub
      ? visible(render(h(UM.BusinessAdminHub, { ledger: ledger(scope), billing, board, viewerId: U_A1, tenantName: "Harbor Realty", notCountedIds: [] })))
      : absent("BusinessAdminHub")
    const lead = hub("scoped"), owner = hub("tenant")
    check("G1 NEGATIVE (red at base: the team lead was told to \"change a person's role in People and seats\") — a scoped viewer is told who gives the role",
      !/change a person's role in People and seats/.test(lead) && /Your broker or a brokerage admin gives a person this role/.test(lead), lead.slice(0, 800))
    check("G2 POSITIVE CONTROL — the whole-tenant viewer, who can change roles, is still offered it (the finder sees the sentence)",
      /change a person's role in People and seats/.test(owner), owner.slice(0, 600))
  }

  // ═══ H. WEBSITE SETTINGS ══════════════════════════════════════════════════════════════════════════════════════════════
  section("H · website-settings: a real upload button, readable disabled control, filled-from values shown, capped widths")
  {
    const bf = code("app/components/settings/BrandingForm.tsx")
    check("H1 NEGATIVE (red at base: a bare browser \"Choose File\") — the file input is the control, drawn as an Upload logo button",
      /type="file"[\s\S]{0,200}className="peer sr-only"/.test(bf) && /Upload logo/.test(bf))
    check("H2 NEGATIVE (red at base: the hex inputs stretched ~980px) — the hex inputs have a fixed width", count(bf, /className="w-36 px-4/) === 2 && !/className="flex-1 px-4 py-2/.test(bf))
    const yw = code("app/components/settings/YourWebsiteCard.tsx")
    check("H3 NEGATIVE (red at base: a pale disabled \"Connect domain\" with no reason) — a legible disabled style and the reason in words",
      /Enter a domain to connect\./.test(yw) && /disabled:bg-gray-100 disabled:text-gray-700/.test(yw))
    const br = code("app/actions/settings/business-registration.ts"), card = code("app/components/settings/BusinessRegistrationCard.tsx")
    check("H4 NEGATIVE (red at base: \"(from the owner seat)\" over an empty box) — the view carries the derived values and the card shows what a blank field files with",
      /derived: Object\.fromEntries/.test(br) && /k !== "ein"/.test(br) && /data-registration-fallback/.test(card) && /Files as/.test(card))
  }

  console.log(`\n${passed} passed, ${failed} failed · ${failed === 0 ? "WAVE159_SD_PASS" : "WAVE159_SD_FAIL"}${AT_BASE ? ` (ROOT=${ROOT})` : ""}`)
  console.log("BLIND SPOTS: rendered under react-dom/server — no browser, so widths (360/390/768/1440), wrapping and overlap are judged")
  console.log("  from the classes that decide them (F, H, B6), not measured; effects do not run (SeatDoorCard's office list and the")
  console.log("  registration card load in effects, so they are read from source); the admin billing and phone pages are read from")
  console.log("  comment-blanked source, not rendered; the in-memory database stands in for PostgREST (no RLS, no embeds).")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
