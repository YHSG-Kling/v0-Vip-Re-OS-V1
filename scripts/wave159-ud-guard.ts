/**
 * scripts/wave159-ud-guard.ts (npm run test:wave159-ud)
 *
 * WAVE 159 ROUND QZ, screen pass 7 — FIX LANE UD (the broker's view of agent onboarding, /dashboard/onboarding). The independent
 * reviewer's pass-6 scores (scores-p6/score-S6.md, "### onboarding", 20/25, correctness 3) named four defects; this guard holds
 * each fix to its RULE, through the product's own exports and the real page rendered with react-dom/server over a fake database
 * (reads only) — the REAL capture fixture (scripts/preview/fixtures.ts buildFixtures) where the reviewer's numbers came from it.
 *
 *   A. CERTIFIED   "7 finished" beside "Certified 0 of 7", with no reason and no door. The count is now the certify door's own rule
 *                  (isAgentCertified — the agents row active and onboarding_status 'completed', what getCertificationReadiness
 *                  calls "already certified and active"); app/actions/ai-agent-onboarding.ts reads the SAME predicate and the SAME
 *                  exam gate; the card says who certifies, what it needs and where; finished agents waiting on it are listed and
 *                  the one primary door goes to them; a refused agents read is "could not be read", never "0 of N".
 *   B. DAYS        "Average days to finish 61 days" beside rows dated exactly 60 days apart. The card and every row count the
 *                  SAME calendar days (onboardingCalendarDays); each finished row prints its count.
 *   C. DAY 1       "0% complete · day 1 · just started Dec 21, 2026" on Dec 24. "day N" is the CURRICULUM day and says so
 *                  ("curriculum day 1 of 7", the 7 derived from the step writer's own bound), and the start date says how long
 *                  ago it was. FIXTURE: the empty tenant's day-1 agent carried agents.onboarding_status "completed" — certified on
 *                  day 1 at 0%, a pair no writer produces; it now carries the seat flow's "not_started".
 *   D. TASK        two equal outline buttons and rows with no sign they open: exactly one primary door, and every row ends in a
 *                  chevron.
 *   E. INSET       the "Setup help" button sat flush on the viewport's right edge and the header's rule: its row takes the page
 *                  gutter (px-4 / sm:px-6, pt-4).
 *
 * Every NEGATIVE is red on the tree before this lane (849a63bc9, said explicitly in the report) and at base-qz6; every POSITIVE
 * CONTROL holds on all trees and proves the finder still recognises the defect it was written for (CLAUDE.md §2).
 *
 * On the branch:  NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-ud-guard.ts
 * Elsewhere:      W159UD_ROOT=<tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-ud-guard.ts
 * Last lines:     N passed, M failed · WAVE159_UD_PASS | WAVE159_UD_FAIL · BLIND SPOTS
 * Writes nothing.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { blankComments, stripComments } from "./strip-comments"

const ROOT = process.env.W159UD_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
// The capture sets PREVIEW_NOW to its own day and the app reads the real clock; the guard does the same, so the fixture's
// "3 days ago" is three days before the clock the page reads. Fixed at 15:00 UTC — the fixture's own hour.
process.env.PREVIEW_NOW = `${new Date().toISOString().slice(0, 10)}T15:00:00.000Z`

let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  PASS  ${name}`) }
  else { failed++; console.log(`  FAIL  ${name}${detail === undefined ? "" : `\n        ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const quiet = async <T,>(f: () => Promise<T> | T): Promise<any> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e; console.warn = w; console.log = l }
}

// ── the fake database (reads only; every filter the onboarding page and the roster use; `refuse` resolves a refusal) ──────
type Tables = Record<string, any[]>
function fakeDb(tables: Tables, opts: { user?: any; refuse?: string[] } = {}) {
  const refuse = new Set(opts.refuse ?? [])
  const from = (table: string) => {
    const ops: any[] = []
    let single: "single" | "maybe" | null = null, head = false, write = false
    const exec = () => {
      if (write) return { data: null, error: null, count: null }
      // "<table>" refuses every read of it; "<table>:rows" only the row reads (a head count still answers) — the roster's agents
      // read refused while the page's own agent count is not.
      if (refuse.has(table) || (!head && refuse.has(`${table}:rows`))) return { data: null, error: { message: `permission denied for table ${table}`, code: "42501" }, count: null }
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
G.__UD = { React: null as any, db: null as any }
const S = "globalThis.__UD"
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
/** Comment-blanked source (positions kept): a tombstone naming the old shape is not a call site (CLAUDE.md §2). */
const code = (p: string) => blankComments(raw(p))
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;|&#160;/g, " ")
const visible = (html: string) => decode(html.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()
const absent = (what: string) => (AT_BASE ? `ABSENT IN ${ROOT} (${what})` : `${what} did not load`)
const count = (s: string, re: RegExp) => (s.match(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g")) ?? []).length
const fn = (mod: any, name: string) => (typeof mod?.[name] === "function" ? mod[name] : null)

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const B1 = id(1), U_OWN = id(11)

// ── the finders, each with a positive control on the pass-6 specimen ────────────────────────────────────────────────────
/** "Certified N of M" → [N, M]; "Could not be read" → "unread"; absent → null. */
const certifiedFigure = (text: string): [number, number] | "unread" | null => {
  const m = /Certified\s+(\d+)\s+of\s+(\d+)/.exec(text)
  if (m) return [Number(m[1]), Number(m[2])]
  return /Certified\s+Could not be read/.test(text) ? "unread" : null
}
const MON: Record<string, number> = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 }
/** A printed "Sep 20, 2025" → its UTC day number; the guard's OWN calendar count, independent of the product's helper. */
const printedDay = (s: string): number | null => {
  const m = /([A-Z][a-z]{2}) (\d{1,2}), (\d{4})/.exec(s)
  return m && MON[m[1]] !== undefined ? Date.UTC(Number(m[3]), MON[m[1]], Number(m[2])) / 86_400_000 : null
}
/** The days a finished row's own printed dates span (either order the row has used). */
const printedSpan = (row: string): number | null => {
  const s = /started ([A-Z][a-z]{2} \d{1,2}, \d{4})/.exec(row)?.[1], f = /finished ([A-Z][a-z]{2} \d{1,2}, \d{4})/.exec(row)?.[1]
  const a = s ? printedDay(s) : null, b = f ? printedDay(f) : null
  return a !== null && b !== null ? b - a : null
}
/** The header doors (the flex row holding "Open detailed progress"): how many are filled (the primary variant). */
const doorRow = (html: string): string => {
  const at = html.indexOf("Open detailed progress")
  if (at < 0) return ""
  const start = html.lastIndexOf('<div class="flex flex-wrap gap-2">', at)
  const end = html.indexOf("</div>", at)
  return start >= 0 && end > start ? html.slice(start, end) : ""
}
/** Every button-link in the row whose class is the filled (primary) variant — the whole <a>…</a>, label included. */
const primaries = (row: string) => [...row.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)]
  .filter((m) => /data-slot="button"/.test(m[1]) && /class="[^"]*\bbg-primary text-primary-foreground\b/.test(m[1]))
  .map((m) => m[0])
/** Does the setup-help row keep a gutter from the viewport's right edge and the header? */
const insetOk = (cls: string) => /(?:^|\s)(?:px|pr)-[1-9]\d*(?:\s|$)/.test(cls) && /(?:^|\s)(?:pt|py|mt)-[1-9]\d*(?:\s|$)/.test(cls)

async function main() {
  console.log(`WAVE 159 ROUND QZ — FIX LANE UD GUARD  root: ${AT_BASE ? ROOT : "worktree"}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__UD.React = React
  G.React = React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }

  const OR = await load("lib/onboarding/onboarding-roster.ts")
  const page = await load("app/dashboard/onboarding/page.tsx")
  const FX = await load("scripts/preview/fixtures.ts")
  const fixtureDb: Record<string, any[]> | null = typeof FX.buildFixtures === "function" ? await quiet(() => FX.buildFixtures()) : null
  const P = FX.PERSONAS ?? {}
  const run = async (db: any, userId: string): Promise<string> => {
    G.__UD.db = db
    const el = await quiet(() => page.default?.({ searchParams: Promise.resolve({}), params: Promise.resolve({}) }))
    return el?.__threw ? `THREW ${el.__threw}` : render(h("main", null, el))
  }
  const asUser = (tables: Tables, userId: string, refuse: string[] = []) => fakeDb(tables, { user: { id: userId, email: "guard@example.test" }, refuse })
  const ownerHtml = page.default && fixtureDb && P.owner ? await run(asUser(fixtureDb, P.owner.userId), P.owner.userId) : absent("onboarding page / fixtures")
  const ownerText = visible(ownerHtml)
  const emptyHtml = page.default && fixtureDb && P.emptyOwner ? await run(asUser(fixtureDb, P.emptyOwner.userId), P.emptyOwner.userId) : absent("onboarding page / fixtures")
  const emptyText = visible(emptyHtml)
  const mainAgents = (fixtureDb?.agents ?? []).filter((a) => a.brokerage_id === FX.TENANT)

  // ═══ A. CERTIFIED ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · \"Certified\" is the certify door's own rule, said on the card, with the door")
  {
    check("A0 POSITIVE CONTROL — the figure finder reads the pass-6 specimen (\"Certified 0 of 7\") and a refusal (\"Certified Could not be read\")",
      JSON.stringify(certifiedFigure("Average days to finish 61 days Certified 0 of 7")) === "[0,7]" && certifiedFigure("Certified Could not be read") === "unread" && certifiedFigure("no figure") === null)
    check("A0 POSITIVE CONTROL — the page renders the fixture's main tenant (7 agents, every one finished) on this tree",
      /Priya Nandakumar/.test(ownerText) && /Darius Kemp/.test(ownerText) && mainAgents.length === 7
        && (fixtureDb?.agent_onboarding ?? []).filter((o) => o.brokerage_id === FX.TENANT && o.status === "completed").length === 7,
      ownerText.slice(0, 300) || ownerHtml.slice(0, 300))
    // The certify door (app/dashboard/onboarding/admin/agents/[id]/certify-agent-card.tsx) reads "already certified and active" for
    // an agent whose agents row is active with onboarding_status 'completed' — the fixture's main tenant, all seven.
    const doorSays = mainAgents.filter((a) => a.is_active === true && a.onboarding_status === "completed").length
    check("A1 NEGATIVE (red before: \"Certified 0 of 7\" beside seven agents the certify door calls \"already certified and active\") — the card's figure is the door's count",
      JSON.stringify(certifiedFigure(ownerText)) === JSON.stringify([doorSays, 7]) && doorSays === 7, { card: certifiedFigure(ownerText), doorSays })

    const certifiedRule = fn(OR, "isAgentCertified")
    check("A2 NEGATIVE (red before: no shared rule) — isAgentCertified is the door's predicate: active + 'completed' is certified; a day-1 seat ('not_started'), a deactivated seat, an unread row are not",
      !!certifiedRule && certifiedRule({ is_active: true, onboarding_status: "completed" }) === true && certifiedRule({ is_active: true, onboarding_status: "not_started" }) === false
        && certifiedRule({ is_active: false, onboarding_status: "completed" }) === false && certifiedRule(null) === false, certifiedRule ? "" : absent("isAgentCertified"))
    const door = stripComments(raw("app/actions/ai-agent-onboarding.ts"))
    check("A2 NEGATIVE (red before: getCertificationReadiness spelled its own `is_active === true && onboarding_status === \"completed\"`) — the door imports the ONE predicate and the ONE exam gate from the roster module",
      /import\s*\{[^}]*\bisAgentCertified\b[^}]*\}\s*from\s*["']@\/lib\/onboarding\/onboarding-roster["']/.test(door) && /alreadyActive:\s*isAgentCertified\(/.test(door)
        && !/is_active\s*===\s*true\s*&&\s*agent\.onboarding_status\s*===/.test(door)
        && /const CERTIFICATION_PASSING_SCORE\s*=\s*CERTIFICATION_EXAM_PASSING_SCORE\b/.test(door) && !/const CERTIFICATION_PASSING_SCORE\s*=\s*\d/.test(door)
        && OR.CERTIFICATION_EXAM_PASSING_SCORE === 90,
      { gate: OR.CERTIFICATION_EXAM_PASSING_SCORE, at: door.slice(Math.max(0, door.indexOf("alreadyActive") - 60), door.indexOf("alreadyActive") + 120) })
    check("A2 POSITIVE CONTROL — the door still refuses below the gate and still reads the STORED score, gated to a broker or admin (the rule is moved, not weakened)",
      /exam\.bestScore\s*<\s*CERTIFICATION_PASSING_SCORE/.test(door) && /readStoredCertificationScore\(/.test(door) && /isAdminOrBroker\(\{\s*user_type:\s*ctx\.userType\s*\}\)/.test(door))

    // The roster itself, driven: two certified agents with no certificate rows, one finished agent holding two certificates
    // but NOT certified, one in progress. The old count (agents holding ≥ 1 certificate) gives 1; the door's rule gives 2.
    const A = [id(31), id(32), id(33), id(34)], U = [id(41), id(42), id(43), id(44)]
    const rosterTables = (): Tables => ({
      agent_onboarding: [
        { id: id(51), agent_id: A[0], user_id: U[0], brokerage_id: B1, status: "completed", completion_percentage: 100, current_day: 7, start_date: "2026-09-01", certified_at: "2026-10-01T15:00:00Z" },
        { id: id(52), agent_id: A[1], user_id: U[1], brokerage_id: B1, status: "completed", completion_percentage: 100, current_day: 7, start_date: "2026-09-10", certified_at: "2026-10-10T15:00:00Z" },
        { id: id(53), agent_id: A[2], user_id: U[2], brokerage_id: B1, status: "completed", completion_percentage: 100, current_day: 7, start_date: "2026-09-20", certified_at: "2026-10-20T15:00:00Z" },
        { id: id(54), agent_id: A[3], user_id: U[3], brokerage_id: B1, status: "in_progress", completion_percentage: 40, current_day: 3, start_date: "2026-12-01", certified_at: null },
      ],
      agents: [
        { id: A[0], user_id: U[0], brokerage_id: B1, is_active: true, onboarding_status: "completed" },
        { id: A[1], user_id: U[1], brokerage_id: B1, is_active: true, onboarding_status: "completed" },
        { id: A[2], user_id: U[2], brokerage_id: B1, is_active: true, onboarding_status: "not_started" },
        { id: A[3], user_id: U[3], brokerage_id: B1, is_active: true, onboarding_status: "in_progress" },
      ],
      users: [
        { id: U_OWN, brokerage_id: B1, user_type: "broker_owner", first_name: "Dana", last_name: "Whitfield", email: "dana@example.test" },
        { id: U[0], brokerage_id: B1, user_type: "agent", first_name: "Ava", last_name: "Certified" },
        { id: U[1], brokerage_id: B1, user_type: "agent", first_name: "Ben", last_name: "Certified" },
        { id: U[2], brokerage_id: B1, user_type: "agent", first_name: "Cleo", last_name: "Waiting" },
        { id: U[3], brokerage_id: B1, user_type: "agent", first_name: "Dev", last_name: "Learning" },
      ],
      brokerages: [{ id: B1, name: "Larkhaven Realty" }],
      agent_certifications: [{ agent_id: A[2], cert_type: "onboarding", certification_name: "Platform Fundamentals" }, { agent_id: A[2], cert_type: "onboarding", certification_name: "Compliance Basics" }],
    })
    const roster = OR.loadOnboardingRoster ? await quiet(() => OR.loadOnboardingRoster(fakeDb(rosterTables()), B1)) : null
    const row = (aid: string) => (roster?.agents ?? []).find((r: any) => r.agentId === aid)
    check("A3 NEGATIVE (red before: \"certified\" = holds at least one onboarding certificate) — the roster counts the door's rule: 2 certified; the finished agent with two certificates is not, and waits on certification",
      !!roster && roster.certifiedAgents === 2 && row(A[0])?.certified === true && row(A[2])?.certified === false && row(A[3])?.certified === false
        && typeof OR.isAwaitingCertification === "function" && OR.isAwaitingCertification(row(A[2])) === true && OR.isAwaitingCertification(row(A[0])) === false && OR.isAwaitingCertification(row(A[3])) === false,
      roster ? { certifiedAgents: roster.certifiedAgents, rows: (roster.agents ?? []).map((r: any) => [r.agentName, r.certified]) } : absent("loadOnboardingRoster"))
    check("A3 POSITIVE CONTROL — the certificate count survives per agent (the detailed table's \"Certs\" column): the waiting agent holds 2",
      !!roster && row(A[2])?.certsEarned === 2 && row(A[0])?.certsEarned === 0)
    const refusedRoster = OR.loadOnboardingRoster ? await quiet(() => OR.loadOnboardingRoster(fakeDb(rosterTables(), { refuse: ["agents:rows"] }), B1)) : null
    check("A4 NEGATIVE (red before: a refused agents read counted as \"0 certified\") — certification is UNKNOWN, never \"not certified\", when the agents rows cannot be read",
      !!refusedRoster && refusedRoster.certifiedAgents === null && (refusedRoster.agents ?? []).every((r: any) => r.certified === null) && (refusedRoster.agents ?? []).length === 4,
      refusedRoster ? { certifiedAgents: refusedRoster.certifiedAgents, rows: (refusedRoster.agents ?? []).map((r: any) => r.certified) } : absent("loadOnboardingRoster"))
    const refusedHtml = page.default ? await run(asUser(rosterTables(), U_OWN, ["agents:rows"]), U_OWN) : ""
    check("A4 NEGATIVE — the page says so: \"Certified · Could not be read\" (and no \"Review & certify\" built on an unread fact)",
      certifiedFigure(visible(refusedHtml)) === "unread" && !/Review & certify/.test(visible(refusedHtml)), visible(refusedHtml).slice(0, 500))

    const waitHtml = page.default ? await run(asUser(rosterTables(), U_OWN), U_OWN) : ""
    const waitText = visible(waitHtml)
    const gate = OR.CERTIFICATION_EXAM_PASSING_SCORE
    check("A5 NEGATIVE (red before: no reason, no door) — the card says what certifying is: not finishing; a broker or admin, on the agent's record, Certify & activate, the exam gate the door enforces",
      /Finishing the curriculum does not certify an agent/.test(waitText) && /A broker or admin certifies them from their record with Certify & activate/.test(waitText)
        && typeof gate === "number" && waitText.includes(`best certification-exam score is ${gate}% or higher`) && /full platform access/.test(waitText),
      waitText.slice(waitText.indexOf("Across your agents"), waitText.indexOf("Across your agents") + 600))
    const waitDoors = doorRow(waitHtml)
    const certifyDoor = /<a\b[^>]*>Review &amp; certify \(1\)<\/a>/.exec(waitDoors)?.[0] ?? ""
    check("A5 NEGATIVE — the finished agent waiting on it is listed and opens their record (the door), and the one primary action goes there",
      /Finished, waiting for certification \(1\)/.test(waitText) && new RegExp(`id="awaiting-certification"[\\s\\S]*href="/dashboard/onboarding/admin/agents/${A[2]}"`).test(waitHtml)
        && primaries(waitDoors).length === 1 && primaries(waitDoors)[0] === certifyDoor
        && new RegExp(`href="/dashboard/onboarding/admin/agents/${A[2]}"`).test(certifyDoor),
      { doors: primaries(waitDoors), certifyDoor, list: /Finished, waiting for certification/.test(waitText) })
    check("A6 POSITIVE CONTROL — with every finished agent certified (the fixture), nothing waits: no \"Review & certify\", no waiting list",
      !/Review & certify/.test(ownerText) && !/waiting for certification/.test(ownerText) && /Open detailed progress/.test(ownerText), ownerText.slice(0, 300))
  }

  // ═══ B. DAYS ══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · the card's \"Average days to finish\" and every finished row count the same days")
  {
    const startedIso = "2025-09-20", finishedIso = "2025-11-19T15:00:00.000Z"
    const oldCount = Math.ceil((new Date(finishedIso).getTime() - new Date(startedIso).getTime()) / 86_400_000)
    check("B0 POSITIVE CONTROL — the pass-6 arithmetic on a fixture pair (date-only start, 15:00 finish) gives 61 while the two printed dates are 60 days apart: the defect the finder looks for",
      oldCount === 61 && printedSpan("100% complete · finished Nov 19, 2025 · started Sep 20, 2025") === 60 && printedSpan("started Sep 20, 2025 · finished Nov 19, 2025") === 60)
    const cal = fn(OR, "onboardingCalendarDays")
    check("B1 NEGATIVE (red before: no shared count) — onboardingCalendarDays counts the printed UTC dates: Sep 20 → Nov 19 15:00 is 60; a missing date is null, not 0",
      !!cal && cal(startedIso, finishedIso) === 60 && cal("2026-12-21", new Date("2026-12-24T23:30:00Z")) === 3 && cal(null, finishedIso) === null, cal ? "" : absent("onboardingCalendarDays"))
    const roster = OR.loadOnboardingRoster && fixtureDb ? await quiet(() => OR.loadOnboardingRoster(fakeDb(fixtureDb), FX.TENANT)) : null
    const finishedRows: string[] = (roster?.agents ?? []).filter((r: any) => r.status === "completed").map((r: any) => (OR.onboardingRowDetail ? OR.onboardingRowDetail(r) : ""))
    const spans = finishedRows.map(printedSpan)
    const meanSpan = spans.length && spans.every((s) => s !== null) ? Math.round((spans as number[]).reduce((s, d) => s + d, 0) / spans.length) : null
    check("B2 NEGATIVE (red before: 61 beside rows 60 days apart) — over the real fixture, the roster's average is the mean of the spans its own rows print",
      !!roster && finishedRows.length === 7 && meanSpan !== null && roster.avgDaysToComplete === meanSpan, { avg: roster?.avgDaysToComplete, spans })
    check("B3 NEGATIVE (red before: rows printed no count) — every finished row prints its day count, and it is its own dates' span",
      finishedRows.length === 7 && finishedRows.every((r, i) => spans[i] !== null && r.includes(` · ${spans[i]} days`)), finishedRows.slice(0, 2))
    check("B4 NEGATIVE (rendered; red before: \"Average days to finish 61 days\") — the page's card reads the rows' number",
      meanSpan !== null && new RegExp(`Average days to finish ${meanSpan} days`).test(ownerText), ownerText.slice(ownerText.indexOf("Across your agents"), ownerText.indexOf("Across your agents") + 160))
  }

  // ═══ C. DAY 1 ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · \"day N\" names the curriculum day; the start says how long ago")
  {
    const detail = fn(OR, "onboardingRowDetail")
    const base = { status: "in_progress", percentComplete: 0, currentDay: 1, isStalled: false, daysSinceLastActivity: null, lastActivityAt: null, startedAt: "2026-12-21", finishedAt: null }
    const out = detail ? detail({ ...base, daysSinceStart: 3, certified: false }) : ""
    check("C0 POSITIVE CONTROL — the bare-day finder flags the pass-6 row and passes a named one",
      /· day \d+ ·/.test("0% complete · day 1 · just started Dec 21, 2026") && !/· day \d+ ·/.test("0% complete · curriculum day 1 of 7 · just started Dec 21, 2026 (3 days ago)"))
    // PIN MOVED (wave 159 round QZ pass 12, lane AD): "curriculum day N of 7 · just started" is "lesson N of 7 · started <date>" —
    // the number counts lessons, and "day 1" beside "4 days ago" contradicted itself. The rule (named unit, how long ago) is unchanged.
    check("C1 NEGATIVE (red before: \"0% complete · day 1 · just started Dec 21, 2026\" on Dec 24) — the row names the curriculum day and how long ago the start was",
      out === "0% complete · lesson 1 of 7 · started Dec 21, 2026 (3 days ago)" && !/· (curriculum )?day \d+ /.test(out), out || absent("onboardingRowDetail"))
    check("C1 NEGATIVE — started today says \"today\"; a curriculum day past the curriculum is not printed \"of 7\"",
      !!detail && detail({ ...base, daysSinceStart: 0 }).endsWith("(today)") && /lesson 9 ·/.test(detail({ ...base, currentDay: 9, daysSinceStart: 1 })))
    const writer = stripComments(raw("lib/kernel/agent-onboarding.ts"))
    const loopBound = Number(/for\s*\(\s*let\s+day\s*=\s*1\s*;\s*day\s*<=\s*(\d+)\s*;/.exec(writer)?.[1] ?? NaN)
    const capBound = Number(/nextCurrentDay:\s*(\d+)\s*\}/.exec(writer)?.[1] ?? NaN)
    check("C2 NEGATIVE (red before: no named curriculum length) — the \"of N\" is the step writer's own bound (computeProgress loops days 1..N and caps at N), derived, not pinned",
      Number.isFinite(loopBound) && loopBound === capBound && OR.ONBOARDING_CURRICULUM_DAYS === loopBound, { loopBound, capBound, constant: OR.ONBOARDING_CURRICULUM_DAYS })
    const roster = OR.loadOnboardingRoster ? await quiet(() => OR.loadOnboardingRoster(fakeDb({
      agent_onboarding: [{ id: id(61), agent_id: id(62), user_id: id(63), brokerage_id: B1, status: "in_progress", completion_percentage: 0, current_day: 1, start_date: "2026-12-21", certified_at: null }],
      agents: [{ id: id(62), user_id: id(63), brokerage_id: B1, is_active: true, onboarding_status: "not_started" }],
    }), B1, new Date("2026-12-24T18:00:00Z"))) : null
    check("C3 NEGATIVE (red before: daysSinceStart rounded a date-only start UP) — the roster's start-to-today count is the calendar count the row prints: Dec 21 → Dec 24 is 3",
      roster?.agents?.[0]?.daysSinceStart === 3, roster?.agents?.[0] ?? absent("loadOnboardingRoster"))
    const ari = /Ari Lund[\s\S]{0,140}/.exec(emptyText)?.[0] ?? ""
    const start = (fixtureDb?.agent_onboarding ?? []).find((o) => o.brokerage_id === FX.EMPTY_TENANT)?.start_date
    const expectAgo = start ? Math.round((Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) : NaN
    check("C4 NEGATIVE (rendered over the real fixture's empty tenant; red before: \"day 1 · just started\") — Ari Lund's row names the curriculum day and how many days ago the start was",
      new RegExp(`Ari Lund\\s+0% complete · lesson 1 of 7 · started [A-Z][a-z]{2} \\d{1,2}, \\d{4} \\(${expectAgo} days ago\\)`).test(emptyText), { ari, expectAgo })
    const seats = (fixtureDb?.agent_onboarding ?? []).filter((o) => o.status === "in_progress" && !o.certified_at && (o.completion_percentage ?? 0) === 0)
    const seatAgents = seats.map((o) => (fixtureDb?.agents ?? []).find((a) => a.id === o.agent_id))
    check("C5 NEGATIVE / FIXTURE (red before: the empty tenant's day-1 agent carried agents.onboarding_status \"completed\" — certified at 0% on day 1) — a fresh day-1 record sits beside the seat flow's \"not_started\"",
      seats.length > 0 && seatAgents.every((a) => a && a.onboarding_status === "not_started"), seatAgents.map((a) => a?.onboarding_status))
    check("C5 POSITIVE CONTROL — the main tenant's finished agents are still certified in the fixture (the change touched only the fresh seat)",
      mainAgents.length === 7 && mainAgents.every((a) => a.is_active === true && a.onboarding_status === "completed"))
    // The door's rule applied by the GUARD (not the product's helper) to the empty tenant's agents row.
    const emptyDoorSays = (fixtureDb?.agents ?? []).filter((a) => a.brokerage_id === FX.EMPTY_TENANT && a.is_active === true && a.onboarding_status === "completed").length
    check("C6 NEGATIVE (rendered; red before: the card counted certificates, 0, while the certify door called the day-1 agent \"already certified and active\", 1) — the empty tenant's card is the door's count, and that count is 0 of 1",
      JSON.stringify(certifiedFigure(emptyText)) === JSON.stringify([emptyDoorSays, 1]) && emptyDoorSays === 0, { card: certifiedFigure(emptyText), doorSays: emptyDoorSays })
  }

  // ═══ D. TASK ══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · one primary door; every row says it opens")
  {
    const pass6 = `<div class="flex flex-wrap gap-2"><a data-slot="button" class="inline-flex border bg-background shadow-xs" href="/dashboard/onboarding/admin/agents">Open detailed progress</a><a data-slot="button" class="inline-flex border bg-background shadow-xs" href="/dashboard/education">Manage curriculum</a></div>`
    check("D0 POSITIVE CONTROL — the primary finder sees no primary in the pass-6 door row and one in a row with a filled button",
      primaries(doorRow(pass6)).length === 0 && primaries(doorRow(pass6.replace("inline-flex border bg-background shadow-xs\" href=\"/dashboard/onboarding/admin/agents", "inline-flex bg-primary text-primary-foreground hover:bg-primary/90\" href=\"/dashboard/onboarding/admin/agents"))).length === 1)
    const doors = doorRow(ownerHtml)
    check("D1 NEGATIVE (red before: two outline buttons of equal weight) — exactly one door is primary: with nobody waiting on certification, \"Open detailed progress\"",
      primaries(doors).length === 1 && /Open detailed progress/.test(primaries(doors)[0] ?? "") && /Manage curriculum/.test(doors), primaries(doors))
    const rows = [...ownerHtml.matchAll(/<a\b[^>]*href="\/dashboard\/onboarding\/admin\/agents\/[^"]+"[^>]*>[\s\S]*?<\/a>/g)].map((m) => m[0])
    check("D2 NEGATIVE (red before: rows gave no sign they open) — every roster row opens its agent and ends in a chevron (hidden from screen readers; the name is the link text)",
      rows.length === 7 && rows.every((r) => /<svg\b[^>]*aria-hidden="true"/.test(r) && /lucide-chevron-right/.test(r)), { rows: rows.length, first: rows[0]?.slice(0, 300) })
  }

  // ═══ E. INSET ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("E · the \"Setup help\" button keeps the page's gutter")
  {
    check("E0 POSITIVE CONTROL — the inset finder flags the pass-6 row (\"mb-4 flex justify-end\", flush right and against the header) and passes a gutter",
      !insetOk("mb-4 flex justify-end") && insetOk("flex justify-end px-4 pt-4 sm:px-6"))
    const SETUP = await load("app/components/features/onboarding/AISetupAssistant.tsx")
    const html = fn(SETUP, "AISetupAssistant") ? render(h(SETUP.AISetupAssistant, { brokerageId: "b1", agentId: "a1" })) : `NOT RENDERED ${SETUP?.__err ?? ""}`
    const rowClass = /<div class="([^"]*)" data-setup-help="">/.exec(html)?.[1] ?? /<div data-setup-help="" class="([^"]*)">/.exec(html)?.[1] ?? ""
    check("E1 POSITIVE CONTROL — the real setup assistant renders its in-flow trigger row (pass 6, lane TE — not undone)", /data-setup-help=""/.test(html) && /Setup help/.test(html), html.slice(0, 200))
    check("E1 NEGATIVE (red before: flush against the viewport's right edge and the header's rule) — the row takes the page gutter: 16 px, 24 px from sm, from the right and from the header",
      insetOk(rowClass) && /\bpx-4\b/.test(rowClass) && /\bsm:px-6\b/.test(rowClass) && /\bpt-4\b/.test(rowClass) && !/\bfixed\b|launcher-slot-/.test(rowClass), rowClass)
  }

  // ═══ F. THE SECOND OVERVIEW (integrator, after lane UD) ═══════════════════════════════════════════════════════════════
  section("F · the admin onboarding overview counts days the roster's way")
  {
    // getAdminOnboardingOverview (app/actions/onboarding/progress.ts) feeds "Average N days to certify" on the onboarding
    // dashboard. It carried the same Math.ceil the lane retired from the roster, so it could read 61 beside rows 60 apart.
    const ceilDays = (src: string) => /Math\.ceil\(\s*\([^;]*?\)\s*\/\s*\(\s*1000\s*\*\s*60\s*\*\s*60\s*\*\s*24\s*\)/.test(src)
    check("F0 POSITIVE CONTROL — the finder flags the retired ceil day count and passes the shared helper",
      ceilDays("Math.ceil((now.getTime() - new Date(o.start_date).getTime()) / (1000 * 60 * 60 * 24))") && !ceilDays("onboardingCalendarDays(o.start_date, now) ?? 0"))
    const progress = stripComments(raw("app/actions/onboarding/progress.ts"))
    const overview = progress.slice(progress.indexOf("export async function getAdminOnboardingOverview"))
    check("F1 NEGATIVE (red before: two Math.ceil day counts) — the overview's days since start and its average both read onboardingCalendarDays",
      overview.length > 0 && !ceilDays(overview) && (overview.match(/onboardingCalendarDays\(/g) ?? []).length >= 2 &&
        /import\s*\{[^}]*\bonboardingCalendarDays\b[^}]*\}\s*from\s*"@\/lib\/onboarding\/onboarding-roster"/.test(progress))
  }

  console.log(`\n${passed} passed, ${failed} failed · ${failed === 0 ? "WAVE159_UD_PASS" : "WAVE159_UD_FAIL"}${AT_BASE ? ` (ROOT=${ROOT})` : ""}`)
  console.log("BLIND SPOTS: rendered under react-dom/server over a fake database (reads only) — no browser, so the 390/1440 layout, wrapping")
  console.log("  and the setup button's measured inset are judged from classes, not pixels; the certify door itself (a \"use server\" action)")
  console.log("  is judged from comment-stripped source (its module is stubbed here), and its live refusal is not exercised; the fixture's")
  console.log("  \"today\" is set like the capture's (PREVIEW_NOW = today 15:00 UTC).")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed · WAVE159_UD_FAIL (threw)`); process.exit(1) })
