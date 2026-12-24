#!/usr/bin/env tsx
/**
 * scripts/wave159-fq6-guard.ts (npm run test:wave159-fq6) — WAVE 159 · ROUND QZ · SCREEN-FIX LANE FQ6 (pass 2):
 * Coaching, Academy, Videos and Support, from the independent after-07e7 scores (score-S1 coaching, score-S4 academy /
 * videos / support).
 *
 * WHAT IT PROVES, by driving the product's own modules and rendering its own components (never a copy of them):
 *   A. COACHING
 *      A1 the kernel's production win says the closings are THIS YEAR's (composeCoachingBrief) — the Weekly Report drew
 *         "2 closings booked ($22,572 GCI year-to-date)" under "This Week's Wins".
 *      A2 the Weekly Report heads its wins "What's working", never "This Week's Wins" (the wins are 90-day / YTD measures).
 *      A3 the page does not stretch to the viewport (no min-h-screen on its root), nothing sticky below lg (a sticky card is a
 *         layer the fixed bottom nav covers) — and, since wave 159 round QZ pass 7 (lane UB), nothing sticky at all: the report
 *         column carries the Interventions card instead — and the "Generate New Report" label wraps.
 *      A4 the competency evidence line names the window its strengths/improvements were counted over ("in the last 90
 *         days"), because Call Behavior on the same page lists the last 7 days.
 *   B. ACADEMY
 *      B1 academyAuthorLine: the author's name, else the brokerage's name (or "Your brokerage"), else "Platform library" —
 *         never "System"; academyImageSrc admits https / same-origin only.
 *      B2 getAcademyContent hands the page author_name (from the authored_by embed, named by its FK column — learning_modules
 *         has three FKs to users, a bare users(...) embed is PGRST201) and brokerage_scoped.
 *      B3 getFeaturedModule hands the page the module's cover (sanitized); getAcademyViewer the session tenant's name, logo
 *         and brand color (sanitized), and a refused brokerage read is null, never a throw.
 *      B4 the featured course has a real cover or a TITLED cover (FeaturedModuleCover) — never a grey box with an icon.
 *      B5 the hero says when points start (from POINT_EARNING_ACTIONS / POINT_VALUES) when the agent has 0 points; its
 *         "Generate My Learning Path" is secondary (outline), not a second primary.
 *      B6 the ranking is one row (no 280 px card), a refused board read is said (getLeaderboardWidget unavailable), and an
 *         empty board says what it ranks.
 *      B7 the PAGE: the ranking row sits under the hero (no lg:grid-cols-4 side column), resource rows name their author
 *         (no "by System"), titles wrap (no `truncate`), the meta is one line, "Open" is secondary, the featured course has
 *         the titled cover, and the Learning Center has ONE primary button.
 *      B8 Scripts & Templates speaks to the agent, not in implementation language ("cloned … not built as Academy courses").
 *   C. VIDEOS
 *      C1 scriptCardExcerpt starts after a first sentence that only restates the title, cuts at a word, "…" only when cut.
 *      C2 the library page uses it (grid and list) — no `script_content.slice(0, N)}...`.
 *      C3 titles wrap (no line-clamp-1 / truncate on the script title); the filters fill the width below md; the stat and
 *         filter cards carry no dead padding; the stats row does not stretch the AI Videos card (items-start).
 *      C4 the AI Videos card: with no video made it is ONE line naming the next step (approved scripts, a stock presenter
 *         and voice or the twin avatar), not "Views this week — No performance data yet"; a video's name is its title
 *         (ai_video_projects has no project_name); no views/4 "this week" figure.
 *   D. SUPPORT
 *      D1 "My Tickets (0)" — the count is always shown once read; no number over a refused read.
 *      D2 the Fraud & Trust Network is "In this workspace", not under "Helpful external references".
 *      D3 the external realtor.com link is not named "Market Insights" (an in-app page's name) and says it is external.
 *      D4 no dead band above the search box; article summaries are whole on a phone (no unconditional line-clamp).
 *
 * Red at base:  W159FQ6_ROOT=<the base-qz2 tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-fq6-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-fq6-guard.ts
 * Last lines:   N passed, M failed · WAVE159_FQ6_PASS | WAVE159_FQ6_FAIL · BLIND SPOTS
 * Reads only; writes nothing.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL, fileURLToPath } from "node:url"
import { join, relative, sep } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159FQ6_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** comments stripped, strings kept — class names and copy live in string literals (CLAUDE.md §2: never hand-roll a stripper). */
const code = (f: string) => stripComments(raw(f))
/** comments AND string contents blanked — for scans that look for code tokens only. */
const tokens = (f: string) => blankStrings(stripComments(raw(f)))

// ── seams: modules load from ROOT; Next-only specifiers, the supabase clients and the session are stubbed ─────────────────
const G = globalThis as any
G.__FQ6 = { React: null as any, db: null as any, session: null as any, authUser: null as any, seed: null as any }
const S = "globalThis.__FQ6"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export const useParams = () => ({}); export function redirect(u) { throw new Error('REDIRECT ' + u) }; export function notFound() { throw new Error('NOT_FOUND') }",
}
/** Whole-module stand-ins (the module's exports are exactly these). */
const FULL: Record<string, string> = {
  "lib/supabase/server.ts": `export const createClient = async () => ${S}.db; export const createServerClient = createClient`,
  "lib/supabase/service.ts": `export const createServiceClient = () => ${S}.db`,
  "lib/supabase/client.ts": `export const createClient = () => ${S}.db; export const supabase = new Proxy({}, { get: (_t, p) => ${S}.db?.[p] }); export default supabase; export const isSupabaseConfigured = () => !!(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) /* the real body (folded from services/supabase.ts, wave 159 round QZ); useAuth imports it */`,
}
/** One door overridden; every other export is the real module's. */
const PARTIAL: Record<string, string> = {
  "lib/identity/get-agent-context.ts": `export const getAgentContext = async () => ({ ...${S}.session })`,
}
/** Server actions this guard DRIVES; every other app/actions file is a stub (nothing in it is called). */
const DRIVEN_ACTIONS = new Set(["app/actions/academy.ts", "app/actions/academy-learning.ts", "app/actions/gamification.ts"])
/** Client files whose useState is seeded BY CALL ORDER for one render (their state is set in an effect, which SSR never runs). */
const SEEDED = ["app/academy/page.tsx", "app/academy/components/os/embedded-leaderboard-widget.tsx", "app/components/features/video/VideosDashboard.tsx"]
const reactShim = (key: string) => `const G = globalThis; const R = G.__FQ6.React; export default R;
export const useEffect = R.useEffect, useLayoutEffect = R.useLayoutEffect, useMemo = R.useMemo, useCallback = R.useCallback, useRef = R.useRef, useId = R.useId, useContext = R.useContext, useReducer = R.useReducer, useTransition = R.useTransition, Fragment = R.Fragment, createElement = R.createElement, Suspense = R.Suspense;
export function useState(init) { const s = G.__FQ6.seed; if (s && s.key === ${JSON.stringify(key)}) { const k = s.i++; if (Object.prototype.hasOwnProperty.call(s.values, k)) return R.useState(s.values[k]) } return R.useState(init) }`
function actionStub(file: string): string {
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
const relOf = (url: string): string | null => {
  if (!url.startsWith("file:")) return null
  const r = relative(ROOT, fileURLToPath(url.split("?")[0]))
  return r.startsWith("..") ? null : r.split(sep).join("/")
}
registerHooks({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- node:module's ResolveHookSync shape (the repo's idiom)
  resolve(spec: string, ctx: any, next: any) {
    const parent = String(ctx?.parentURL ?? "")
    if (spec === "react" && SEEDED.some((f) => parent === realUrl(f))) return { url: dataUrl(reactShim(parent)), shortCircuit: true }
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if (parent.startsWith("data:")) return r // a stand-in's own `export * from` the real file
    const url = String(r.url ?? "")
    const rel = relOf(url)
    if (!rel) return r
    if (FULL[rel] !== undefined) return { url: dataUrl(FULL[rel]), shortCircuit: true }
    if (PARTIAL[rel] !== undefined) return { url: dataUrl(`export * from ${JSON.stringify(url.split("?")[0])}\n${PARTIAL[rel]}`), shortCircuit: true }
    if (rel.startsWith("app/actions/") && /\.tsx?$/.test(rel) && !DRIVEN_ACTIONS.has(rel)) return { url: dataUrl(actionStub(fileURLToPath(url.split("?")[0]))), shortCircuit: true }
    return r
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim()
const quiet = async <T>(f: () => Promise<T>): Promise<T | { threw: string }> => {
  const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}
  try { return await f() } catch (err) { return { threw: String((err as Error)?.message ?? err).slice(0, 300) } } finally { console.error = e; console.warn = w }
}
/** Every class token in rendered HTML. */
const classTokens = (html: string): string[] => [...html.matchAll(/\bclass="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/).filter(Boolean))
/** The opening tag of the innermost element of `tag` that encloses the first occurrence of `text`. */
function openTagBefore(html: string, text: string, tag: string): string {
  const at = html.indexOf(text)
  if (at < 0) return ""
  const open = html.lastIndexOf(`<${tag}`, at)
  return open < 0 ? "" : html.slice(open, html.indexOf(">", open) + 1)
}

/** An in-memory supabase client: eq / in filters over the rows handed to it, a refused table answers 42501, every select
 *  string is recorded. Every read resolves { data, error } — the client never throws, like supabase-js. */
type Row = Record<string, any>
function fakeDb(tables: Record<string, Row[]>, refuse: ReadonlySet<string> = new Set(), selects: Array<{ table: string; sel: string }> = []) {
  const from = (t: string) => {
    const preds: Array<(r: Row) => boolean> = []
    let lim = Infinity
    const result = () => (refuse.has(t)
      ? { data: null, error: { message: `permission denied for table ${t}`, code: "42501" } }
      : { data: (tables[t] ?? []).filter((r) => preds.every((p) => p(r))).slice(0, lim), error: null })
    const b: any = {
      select: (s?: string) => { selects.push({ table: t, sel: String(s ?? "*") }); return b },
      order: () => b, gte: () => b, lte: () => b, not: () => b, neq: () => b, contains: () => b, overlaps: () => b, ilike: () => b, or: () => b,
      limit: (n: number) => { lim = n; return b },
      eq: (c: string, v: unknown) => { preds.push((r) => r[c] === undefined || String(r[c]) === String(v)); return b },
      in: (c: string, vs: unknown[]) => { preds.push((r) => r[c] === undefined || vs.map(String).includes(String(r[c]))); return b },
      maybeSingle: async () => { const r = result(); return r.error ? r : { data: (r.data ?? [])[0] ?? null, error: null } },
      single: async () => { const r = result(); return r.error ? r : { data: (r.data ?? [])[0] ?? null, error: null } },
      then: (res: any, rej: any) => Promise.resolve(result()).then(res, rej),
    }
    return b
  }
  return { from, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: G.__FQ6.authUser }, error: null }) },
    channel: () => ({ on() { return this }, subscribe() { return this } }), removeChannel() {} }
}
G.__FQ6.db = fakeDb({})

// ── fixture ids ───────────────────────────────────────────────────────────────────────────────────────────────────────
const B1 = "11111111-1111-4111-8111-111111111111", U_AGENT = "a0000000-0000-4000-8000-000000000002", AG = "c0000000-0000-4000-8000-000000000002"
const U_OWNER = "a0000000-0000-4000-8000-000000000001"

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__FQ6.React = React
  // A tree outside this checkout (W159FQ6_ROOT) is compiled without its tsconfig, so its JSX is the classic transform
  // (React.createElement on a global) — give it the same React, so the base renders and fails on its own defects.
  G.React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  /** Render a SEEDED file's component with its useState seeded by call order. */
  const seeded = (file: string, values: Record<number, unknown>, el: any): string => {
    G.__FQ6.seed = { key: realUrl(file), i: 0, values }
    try { return render(el) } finally { G.__FQ6.seed = null }
  }
  console.log(`wave159-fq6-guard — tree: ${ROOT}${AT_BASE ? " (BASE)" : ""}`)

  // ═══ A. COACHING ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · Coaching: wins are not \"this week's\"; the page does not stretch; nothing sticky below lg; the evidence names its window")
  {
    const AC = await load("lib/kernel/agent-coaching.ts")
    const compose = fn(AC, "composeCoachingBrief")
    /** DEFECT: a production win that counts closings without saying they are this year's. */
    const unlabeledYtd = (s: string) => /\bclosings? booked(?! this year)\b/.test(s)
    check("A1 POSITIVE CONTROL the finder flags the base sentence (\"2 closings booked ($22,572 GCI year-to-date)\")", unlabeledYtd("2 closings booked ($22,572 GCI year-to-date) — real production on the board.") && !unlabeledYtd("2 closings booked this year ($22,572 GCI year-to-date)"))
    if (compose) {
      const stats = { agentId: AG, name: "Jordan Reyes", ytdGci: 22572, closings: 2, activeDeals: 0, avgHealthScore: null, tours: 0, offers: 0, appointments: 0, noShows: 0, staleContacts: 0, lessonsAssigned: 0, lessonsCompleted: 0, educationCompletionPct: null }
      const brief = compose(stats, {})
      const win = (brief?.strengths ?? []).find((s: string) => /closing/.test(s)) ?? ""
      check("A1 NEGATIVE (red at base) — the production win says the closings are this year's: \"2 closings booked this year ($22,572 GCI year-to-date)\"",
        /^2 closings booked this year \(\$22,572 GCI year-to-date\)/.test(win) && !unlabeledYtd(win), win)
      const one = (compose({ ...stats, closings: 1, ytdGci: 0 }, {})?.strengths ?? []).find((s: string) => /closing/.test(s)) ?? ""
      check("A1 POSITIVE one closing, no GCI: \"1 closing booked this year\" with no dollar clause", /^1 closing booked this year — /.test(one), one)
    } else check("A1 composeCoachingBrief loads", false, AC.__err ?? absent("composeCoachingBrief"))

    const CC = await load("app/dashboard/coaching/coaching-dashboard-client.tsx")
    if (fn(CC, "CoachingDashboardClient")) {
      const report = { overall_score: null, headline: "A steady week", wins: ["2 closings booked this year ($22,572 GCI year-to-date) — real production on the board."], gaps: [],
        top_recommendation: "Close every call with a date on the calendar.", why_this_focus: "Two calls ended without a next step.", focus_evidence: ["1 strength vs 2 improvement notes from coached calls in the last 90 days"], created_at: "2026-12-16T12:00:00Z" }
      const html = render(h(CC.CoachingDashboardClient, { agentId: AG, brokerageId: B1, userId: U_AGENT, weeklyReport: report, buyerCoaching: [], sellerCoaching: [], interventions: [], moments: [], teamMoments: null,
        suggestions: [{ id: "s1", title: "Call Olivia Bennett", description: null, priority: 1, status: "pending" }],
        callCoachingTips: [{ category: "strength", priority: "low", tip: "Strong open on the Delgado call.", improvement_area: "What is working" }] }))
      const v = visible(html)
      const WEEK_WINS = /This Week.s Wins/
      check("A2 POSITIVE CONTROL the finder flags the base heading", WEEK_WINS.test("This Week's Wins") && WEEK_WINS.test(visible("This Week&#x27;s Wins")))
      check("A2 NEGATIVE (red at base) — the wins are headed \"What's working\", never \"This Week's Wins\"", !WEEK_WINS.test(v) && /What's working/.test(v) && /2 closings booked this year/.test(v), html.startsWith("THREW") ? html : v.slice(0, 300))
      const cls = classTokens(html)
      check("A3 POSITIVE CONTROL the class reader sees a bare `sticky` and `min-h-screen` in a specimen", classTokens('<div class="min-h-screen p-4"><div class="sticky top-6"></div></div>').includes("sticky") && classTokens('<div class="min-h-screen"></div>').includes("min-h-screen"))
      check("A3 NEGATIVE (red at base) — the coaching page's root does not stretch to the viewport (no min-h-screen)", cls.length > 0 && !cls.includes("min-h-screen"), cls.filter((c) => /min-h/.test(c)))
      // PIN MOVED (wave 159 round QZ pass 7, lane UB). The rule held here — nothing sticky below lg (a bare sticky / top-6 was a
      // layer the bottom nav covered) — is unchanged and still asserted. Its second conjunct (an `lg:sticky` must exist) was this
      // lane's own waypoint: the lg-only sticky answered the blank under the report beside the long playbook column, but the card is
      // taller than a laptop viewport (about 1,090 px at 1440), so while it stuck its own bottom sat below the fold, and every
      // full-page capture drew the blank anyway. The column now carries the Interventions card under the report and nothing sticks
      // at any width — which this asserts (no sticky token, prefixed or not), with test:wave159-ub C1/C2 holding the new layout.
      check("A3 NEGATIVE (red at base) — nothing in the coaching grid is sticky below lg (no bare sticky / top-6: below lg it was a layer the bottom nav covered), nor at lg since lane UB (the report column carries the Interventions card instead)",
        cls.length > 0 && !cls.includes("sticky") && !cls.includes("top-6") && !cls.some((c) => /(^|:)sticky$/.test(c)), cls.filter((c) => /sticky|top-6/.test(c)))
      const genBtn = openTagBefore(html, "Generate New Report", "button")
      check("A3 the \"Generate New Report\" label wraps instead of overflowing its button at 1280", /whitespace-normal/.test(genBtn) && /h-auto/.test(genBtn), genBtn)
    } else check("A2 the coaching client renders", false, CC.__err)

    const SF = await load("lib/education/skill-freshness.ts")
    const score = fn(SF, "scoreCompetency")
    if (score) {
      const EMPTY = {
        freshness: [{ area: "objection_handling", lastPracticedDays: null, lastScore: null }, { area: "product_knowledge", lastPracticedDays: null, lastScore: null }, { area: "coursework", lastPracticedDays: null, lastScore: null }],
        objection: { sessions: 0, avgScore: null, byScenario: [] },
        coaching: { strengths: 0, improvements: 0 },
        outcomes: { closings: 0, activeDeals: 0, avgHealthScore: null, tours: 0, offers: 0, appointments: 0, noShows: 0, leadsAssigned: 0, leadsClaimed: 0, medianClaimMinutes: null },
        compliance: { ready: true, blockers: 0, warnings: 0, cePct: null, activeCertifications: 0 },
        modules: { assigned: 0, completed: 0, avgQuizScore: null },
      }
      const line = (coaching: Row) => ((score({ ...EMPTY, coaching }).skills ?? []).find((s: Row) => s.skill === "buyer_consultation")?.evidence ?? []).join(" | ")
      const windowed = line({ strengths: 1, improvements: 2, windowDays: 90 })
      check("A4 NEGATIVE (red at base) — the evidence line names its window: \"1 strength vs 2 improvement notes from coached calls in the last 90 days\"",
        /^1 strength vs 2 improvement notes from coached calls in the last 90 days/.test(windowed), windowed)
      check("A4 POSITIVE evidence with no window stated claims none (the field is optional — never an invented window)", !/in the last/.test(line({ strengths: 1, improvements: 2 })), line({ strengths: 1, improvements: 2 }))
    } else check("A4 scoreCompetency loads", false, SF.__err)
    const RADAR_SETS = /coaching:\s*\{\s*strengths,\s*improvements,\s*windowDays:\s*COMPETENCY_OUTCOME_WINDOW_DAYS\s*\}/
    check("A4 POSITIVE CONTROL the finder recognises the radar handing its window on, and not the base shape", RADAR_SETS.test("coaching: { strengths, improvements, windowDays: COMPETENCY_OUTCOME_WINDOW_DAYS },") && !RADAR_SETS.test("coaching: { strengths, improvements },"))
    check("A4 NEGATIVE (red at base) — the live gatherer hands on the window it counted over (skill-freshness-radar.ts)", RADAR_SETS.test(tokens("lib/education/skill-freshness-radar.ts")))
  }

  // ═══ B. ACADEMY ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · Academy: a real author, a real or titled cover, one source for points, one primary, no blank column")
  {
    const DF = await load("lib/education/delivery-format.ts")
    const authorLine = fn(DF, "academyAuthorLine"), imgSrc = fn(DF, "academyImageSrc")
    check("B1 NEGATIVE (red at base) — academyAuthorLine: the author, else the brokerage (or \"Your brokerage\"), else \"Platform library\"; never \"System\"",
      !!authorLine && authorLine({ authorName: " Dana Whitfield " }) === "Dana Whitfield" && authorLine({ authorName: null, brokerageScoped: true, tenantName: "Larkhaven Realty Group" }) === "Larkhaven Realty Group"
        && authorLine({ brokerageScoped: true, tenantName: null }) === "Your brokerage" && authorLine({}) === "Platform library" && !/System/.test([authorLine({}), authorLine({ brokerageScoped: true })].join()),
      authorLine ? [authorLine({}), authorLine({ brokerageScoped: true })] : absent("academyAuthorLine"))
    check("B1 NEGATIVE (red at base) — academyImageSrc admits an https URL or a same-origin path only",
      !!imgSrc && imgSrc("https://cdn.example/c.jpg") === "https://cdn.example/c.jpg" && imgSrc("/covers/c.jpg") === "/covers/c.jpg" && imgSrc("javascript:alert(1)") === null && imgSrc("//evil.example/x.png") === null && imgSrc("http://plain.example/x.png") === null && imgSrc(null) === null,
      imgSrc ? null : absent("academyImageSrc"))

    // B2 — getAcademyContent, driven over the fake client.
    const AA = await load("app/actions/academy.ts")
    const getContent = fn(AA, "getAcademyContent")
    if (getContent) {
      const selects: Array<{ table: string; sel: string }> = []
      const base = { summary: "s", body: "", gap_tags: [], stage_tags: [], estimated_minutes: 14, view_count: 40, cover_image_url: null, status: "published", created_at: "2026-11-01T00:00:00Z" }
      G.__FQ6.db = fakeDb({ learning_modules: [
        { ...base, id: "m1", title: "Running a listing appointment", channels: ["article"], authored_by: U_OWNER, brokerage_id: B1, author: { first_name: "Dana", last_name: "Whitfield" } },
        { ...base, id: "m2", title: "Writing a clean offer", channels: ["article"], authored_by: U_OWNER, brokerage_id: B1, author: null },
        { ...base, id: "m3", title: "Pricing conversations", channels: ["video"], authored_by: null, brokerage_id: null, author: null },
        { ...base, id: "m4", title: "Open house follow-up", channels: ["video"], authored_by: U_OWNER, brokerage_id: B1, author: [{ first_name: "Sam", last_name: "Ortiz" }] },
      ] }, new Set(), selects)
      const rows = (await quiet(() => getContent({ searchQuery: "" }))) as any
      const by = (id: string) => (Array.isArray(rows) ? rows.find((r: Row) => r.id === id) : null) ?? {}
      check("B2 NEGATIVE (red at base) — getAcademyContent hands the page the author's name and whether the module is the brokerage's own",
        by("m1").author_name === "Dana Whitfield" && by("m1").brokerage_scoped === true && by("m2").author_name === null && by("m2").brokerage_scoped === true
          && by("m3").author_name === null && by("m3").brokerage_scoped === false && by("m4").author_name === "Sam Ortiz",
        Array.isArray(rows) ? rows.map((r: Row) => [r.id, r.author_name, r.brokerage_scoped]) : rows)
      const sel = selects.find((s) => s.table === "learning_modules")?.sel ?? ""
      const BARE_USERS_EMBED = /(^|,)\s*users\s*\(/
      check("B2 POSITIVE CONTROL the PGRST201 finder flags a bare users(...) embed and passes an FK-column one", BARE_USERS_EMBED.test("id, users(first_name)") && !BARE_USERS_EMBED.test("id, author:authored_by(first_name)"))
      check("B2 NEGATIVE (red at base) — the author embed is named by its FK column (author:authored_by(...)), never a bare users(...) embed (three FKs to users → PGRST201)",
        /author:authored_by\(\s*first_name,\s*last_name\s*\)/.test(sel) && !BARE_USERS_EMBED.test(sel) && /\bbrokerage_id\b/.test(sel), sel)
    } else check("B2 getAcademyContent loads", false, AA.__err ?? absent("getAcademyContent"))

    // B3 — getFeaturedModule and getAcademyViewer, driven.
    const AL = await load("app/actions/academy-learning.ts")
    const getFeatured = fn(AL, "getFeaturedModule"), getViewer = fn(AL, "getAcademyViewer")
    G.__FQ6.session = { isAuthenticated: true, userId: U_AGENT, brokerageId: B1, agentId: AG, userType: "agent" }
    if (getFeatured) {
      const featuredWith = async (cover: string | null) => {
        G.__FQ6.db = fakeDb({ learning_modules: [{ id: "m1", title: "Running a listing appointment", summary: "From first call to signed agreement.", estimated_minutes: 14, quiz_questions: [], cover_image_url: cover, status: "published" }] })
        return (await quiet(() => getFeatured())) as any
      }
      const withCover = await featuredWith("https://cdn.example/covers/listing.jpg"), bad = await featuredWith("javascript:alert(1)"), none = await featuredWith(null)
      check("B3 NEGATIVE (red at base) — getFeaturedModule hands on the module's own cover (sanitized: https / same-origin only)",
        withCover?.coverImageUrl === "https://cdn.example/covers/listing.jpg" && bad?.coverImageUrl === null && none?.coverImageUrl === null, { withCover: withCover?.coverImageUrl, bad: bad?.coverImageUrl })
    } else check("B3 getFeaturedModule loads", false, AL.__err ?? absent("getFeaturedModule"))
    if (getViewer) {
      const users = [{ id: U_AGENT, first_name: "Jordan", last_name: "Reyes" }]
      G.__FQ6.db = fakeDb({ users, brokerages: [{ id: B1, name: "Larkhaven Realty Group", logo_url: "https://cdn.example/lark.png", primary_color: "#0a5c7d" }] })
      const ok = (await quiet(() => getViewer())) as any
      G.__FQ6.db = fakeDb({ users, brokerages: [{ id: B1, name: "Larkhaven Realty Group", logo_url: "javascript:alert(1)", primary_color: "red; background:url(x)" }] })
      const unsafe = (await quiet(() => getViewer())) as any
      G.__FQ6.db = fakeDb({ users }, new Set(["brokerages"]))
      const refused = (await quiet(() => getViewer())) as any
      check("B3 NEGATIVE (red at base) — getAcademyViewer hands on the SESSION tenant's name, logo and brand color",
        ok?.brokerageName === "Larkhaven Realty Group" && ok?.brokerageLogoUrl === "https://cdn.example/lark.png" && ok?.brandColor === "#0a5c7d" && ok?.agentName === "Jordan Reyes" && ok?.brokerageId === B1, ok)
      check("B3 POSITIVE an unsafe logo or color is dropped (null), and a REFUSED brokerage read is null — never a throw, never a guessed name",
        unsafe?.brokerageLogoUrl === null && unsafe?.brandColor === null && unsafe?.brokerageName === "Larkhaven Realty Group" && refused && !refused.threw && refused.brokerageName === null && refused.agentName === "Jordan Reyes", { unsafe, refused })
    } else check("B3 getAcademyViewer loads", false, AL.__err ?? absent("getAcademyViewer"))
    G.__FQ6.session = null

    // B4/B5/B8 — the strip file's components.
    const CS = await load("app/academy/components/os/academy-command-strip.tsx")
    const Cover = fn(CS, "FeaturedModuleCover")
    if (Cover) {
      const titled = render(h(Cover, { title: "Running a listing appointment, start to finish", tenantName: "Larkhaven Realty Group", tenantLogoUrl: null, brandColor: "#0a5c7d" }))
      const logo = render(h(Cover, { title: "Running a listing appointment", tenantName: "Larkhaven Realty Group", tenantLogoUrl: "https://cdn.example/lark.png" }))
      const image = render(h(Cover, { title: "Running a listing appointment", coverImageUrl: "https://cdn.example/covers/listing.jpg", tenantName: "Larkhaven Realty Group" }))
      check("B4 NEGATIVE (red at base) — with no cover image the featured course is a TITLED cover: its title over the brand color, with the tenant's initials",
        /data-featured-cover="titled"/.test(titled) && visible(titled).includes("Running a listing appointment, start to finish") && /\bLR\b/.test(visible(titled)) && /background-color:#0a5c7d/.test(titled), visible(titled))
      check("B4 POSITIVE the tenant's logo replaces the initials; a stored cover is drawn as the image itself",
        /<img[^>]*src="https:\/\/cdn\.example\/lark\.png"/.test(logo) && !/\bLR\b/.test(visible(logo)) && /data-featured-cover="image"[^>]*src="https:\/\/cdn\.example\/covers\/listing\.jpg"|src="https:\/\/cdn\.example\/covers\/listing\.jpg"[^>]*data-featured-cover="image"/.test(image), { logo, image })
    } else check("B4 FeaturedModuleCover exists beside the hero strip", false, CS.__err ?? absent("FeaturedModuleCover"))
    const AP = await load("lib/gamification/award-points.ts")
    if (fn(CS, "AcademyCommandStrip")) {
      const props = { agentName: "Jordan Reyes", currentTier: "Unranked", onGenerateLearningPath: () => {}, generating: false }
      const zero = render(h(CS.AcademyCommandStrip, { ...props, completedCount: 1, totalContent: 5, currentPoints: 0 }))
      const earned = render(h(CS.AcademyCommandStrip, { ...props, completedCount: 1, totalContent: 5, currentPoints: 120, currentTier: "Bronze" }))
      const quizValue = AP?.POINT_VALUES?.TRAINING_COMPLETED
      const quizLive = Array.isArray(AP?.POINT_EARNING_ACTIONS) && AP.POINT_EARNING_ACTIONS.some((a: Row) => a.reason === "TRAINING_COMPLETED")
      const vz = visible(zero)
      check("B5 NEGATIVE (red at base) — \"1/5 resources completed\" beside \"0 pts\" says when points start, from the ONE award vocabulary (pass a course quiz, +POINT_VALUES.TRAINING_COMPLETED)",
        /1\/5 resources completed/.test(vz) && /0 pts/.test(vz) && quizLive && typeof quizValue === "number" && vz.includes(`Points start when you pass a course quiz (+${quizValue} each)`) && /finishing a resource on its own earns none/.test(vz), vz)
      check("B5 POSITIVE with points earned the hero does not repeat when points start", /120 pts/.test(visible(earned)) && !/Points start/.test(visible(earned)), visible(earned))
      const gen = classTokens(openTagBefore(zero, "Generate My Learning Path", "button"))
      check("B5 POSITIVE CONTROL the class reader sees the base button's solid white fill (and not a hover:bg-white/10 token)",
        classTokens('<button class="bg-white text-emerald-700 hover:bg-white/90">').includes("bg-white") && !classTokens('<button class="bg-transparent hover:bg-white/10">').includes("bg-white"))
      check("B5 NEGATIVE (red at base) — \"Generate My Learning Path\" is secondary (outline, transparent), not a white primary in the hero",
        gen.length > 0 && !gen.includes("bg-white") && gen.includes("bg-transparent") && gen.includes("border"), gen)
    } else check("B5 the command strip loads", false, CS.__err)
    if (fn(CS, "CategoryCard")) {
      const icon = (p: any) => h("svg", p)
      const scripts = render(h(CS.CategoryCard, { icon, title: "Scripts & Templates", count: 0, description: "Ready-to-use content", state: "elsewhere" }))
      const IMPLEMENTATION = /cloned from|not built as Academy courses/i
      check("B8 POSITIVE CONTROL the finder flags the base sentence", IMPLEMENTATION.test("Scripts and templates are cloned from the Template Marketplace, not built as Academy courses — open it to browse them."))
      check("B8 NEGATIVE (red at base) — Scripts & Templates speaks to the agent (no implementation language) and still points to the Template Marketplace",
        !IMPLEMENTATION.test(visible(scripts)) && /Template Marketplace/.test(visible(scripts)) && !/being prepared/i.test(visible(scripts)), visible(scripts))
      const prep = render(h(CS.CategoryCard, { icon, title: "Video Training", count: 0, description: "Watch and learn" }))
      check("B8 POSITIVE the owner ruling stands: an authored category with nothing published is \"Course being prepared\" and says a manager publishes it",
        /Course being prepared/.test(visible(prep)) && /once a manager publishes it/.test(visible(prep)), visible(prep))
      const cardTag = (scripts.match(/<div[^>]*data-slot="card"[^>]*>/) ?? [""])[0]
      check("B7 the category card carries no dead padding (Card's own py-6 dropped: py-0)", /\bpy-0\b/.test(cardTag) && !/\bpt-6\b/.test(scripts), cardTag)
    } else check("B8 CategoryCard loads", false, CS.__err)

    // B6 — the ranking: the action reports a refused read; the widget is one row.
    const GM = await load("app/actions/gamification.ts")
    const widgetAct = fn(GM, "getLeaderboardWidget")
    if (widgetAct) {
      G.__FQ6.authUser = { id: U_AGENT }
      G.__FQ6.db = fakeDb({ agents: [{ id: AG, brokerage_id: B1, gamification_points: 0 }] }, new Set(["leaderboard_rankings"]))
      const refusedBoard = (await quiet(() => widgetAct({ agentId: AG }))) as any
      G.__FQ6.db = fakeDb({ agents: [{ id: AG, brokerage_id: B1, gamification_points: 0 }], leaderboard_rankings: [] })
      const emptyBoard = (await quiet(() => widgetAct({ agentId: AG }))) as any
      G.__FQ6.authUser = null
      check("B6 NEGATIVE (red at base) — a REFUSED leaderboard read is reported (unavailable: true); a readable empty board is not",
        refusedBoard?.unavailable === true && Array.isArray(refusedBoard?.rankings) && refusedBoard.rankings.length === 0 && !emptyBoard?.unavailable && Array.isArray(emptyBoard?.rankings), { refusedBoard, emptyBoard })
    } else check("B6 getLeaderboardWidget loads", false, GM.__err)
    const WIDGET = "app/academy/components/os/embedded-leaderboard-widget.tsx"
    const LW = await load(WIDGET)
    if (fn(LW, "EmbeddedLeaderboardWidget")) {
      const unread = seeded(WIDGET, { 0: { rankings: [], current_agent: null, unavailable: true }, 1: false }, h(LW.EmbeddedLeaderboardWidget, { agentId: AG }))
      const empty = seeded(WIDGET, { 0: { rankings: [], current_agent: null }, 1: false }, h(LW.EmbeddedLeaderboardWidget, { agentId: AG }))
      const ranked = seeded(WIDGET, { 0: { rankings: [{ id: "r1", agent_id: "x", metric_value: 75, agents: { gamification_points: 75, users: { first_name: "Avery", last_name: "Lane" } } }], current_agent: { rank: 4, points: 25, tier: "Bronze" } }, 1: false }, h(LW.EmbeddedLeaderboardWidget, { agentId: AG }))
      check("B6 NEGATIVE (red at base) — over a refused board the row says it couldn't load, never \"No ranking yet\" / \"Rankings load as activity is logged\"",
        /couldn't load the board/.test(visible(unread)) && !/No ranking yet|Rankings load as activity is logged/.test(visible(unread)), visible(unread))
      check("B6 NEGATIVE (red at base) — an empty board is ONE row that says what it ranks; no 280 px card",
        /No ranking yet this month/.test(visible(empty)) && /ranks the points agents earn this month/.test(visible(empty)) && !/max-h-\[280px\]/.test(empty) && /data-academy-ranking/.test(empty), visible(empty))
      check("B6 POSITIVE a ranked board: the viewer's place, the leader and the link to the full board, in the row",
        /#4 this month · 25 pts/.test(visible(ranked)) && /Leader: Avery Lane · 75 pts/.test(visible(ranked)) && /href="\/dashboard\/motivation"/.test(ranked), visible(ranked))
    } else check("B6 the ranking widget loads", false, LW.__err)

    // B7 — the PAGE, end to end, with the state its effects would set (seeded by call order: 1 = academyContent, 4 = loading,
    // 8 = featured — the same positions at base and on the branch).
    const PAGE_FILE = "app/academy/page.tsx"
    const PAGE = await load(PAGE_FILE)
    if (PAGE.default) {
      const content = [
        { id: "m1", title: "Running a listing appointment, start to finish", type: "sop", view_count: 40, estimated_minutes: 14, author_name: "Dana Whitfield", brokerage_scoped: true },
        { id: "m2", title: "Writing a clean offer: the ten fields buyers' agents miss", type: "sop", view_count: 34, estimated_minutes: 11, author_name: null, brokerage_scoped: true },
        { id: "m3", title: "Pricing conversations with a seller who wants more", type: "loom_link", view_count: 22, estimated_minutes: 6, author_name: null, brokerage_scoped: false },
      ]
      const featured = { id: "m1", title: "Running a listing appointment, start to finish", summary: "From first call to signed agreement.", estimatedMinutes: 14, hasQuiz: false, coverImageUrl: null }
      const html = seeded(PAGE_FILE, { 1: content, 4: false, 8: featured }, h(PAGE.default))
      const v = visible(html)
      check("B7 NEGATIVE (red at base) — resource rows name their author (the person, else the brokerage, else the platform library); none says \"by System\"",
        !/\bSystem\b/.test(v) && /Dana Whitfield · Guide · 14 min · 40 views/.test(v) && /Your brokerage · Guide · 11 min · 34 views/.test(v) && /Platform library · Video · 6 min · 22 views/.test(v),
        html.startsWith("THREW") ? html : v.slice(v.indexOf("Popular Resources"), v.indexOf("Popular Resources") + 400))
      const titleTag = openTagBefore(html, "Writing a clean offer", "h4")
      check("B7 NEGATIVE (red at base) — a resource title WRAPS (no truncate: at 390 all five were cut to \"Running a listing appoi…\")", titleTag.length > 0 && !/\btruncate\b/.test(titleTag), titleTag)
      const buttons = [...html.matchAll(/(<button\b[^>]*>)([\s\S]*?)<\/button>/g)].map((m) => ({ tag: m[1], text: visible(m[2]), primary: classTokens(m[1]).includes("bg-primary") }))
      const opens = buttons.filter((b) => b.text === "Open"), primaries = buttons.filter((b) => b.primary)
      check("B7 POSITIVE CONTROL the button reader counts a default-variant button as primary and an outline one as not",
        classTokens('<button class="bg-primary text-primary-foreground hover:bg-primary/90">').includes("bg-primary") && !classTokens('<button class="border bg-background hover:bg-accent">').includes("bg-primary"))
      check("B7 NEGATIVE (red at base) — \"Open\" on each resource is secondary, and the Learning Center has ONE primary button (\"Start Learning\")",
        opens.length === 3 && opens.every((b) => !b.primary) && primaries.length === 1 && primaries[0].text === "Start Learning",
        { open: opens.map((b) => b.primary), primaries: primaries.map((b) => b.text) })
      check("B7 NEGATIVE (red at base) — the featured course has the titled cover, not a grey box with a book icon", /data-featured-cover="titled"/.test(html) && !/w-48 h-32 bg-muted/.test(html), html.slice(html.indexOf("Featured Module"), html.indexOf("Featured Module") + 300))
      const cls = classTokens(html)
      check("B7 NEGATIVE (red at base) — no right-hand column: the ranking is a row UNDER THE HERO, above the tabs (no lg:grid-cols-4 / lg:col-span-3)",
        !cls.includes("lg:grid-cols-4") && !cls.includes("lg:col-span-3") && v.indexOf("Your ranking") > v.indexOf("Academy & Training Center") && v.indexOf("Your ranking") < v.indexOf("Learning Center"),
        { ranking: v.indexOf("Your ranking"), tabs: v.indexOf("Learning Center"), grid: cls.filter((c) => /lg:(grid-cols|col-span)/.test(c)) })
      check("B7 the print-a-guide link stays (lane QT) but no longer opens the tab ahead of the featured course",
        /Print a guide for a client/.test(v) && v.indexOf("Print a guide for a client") > v.indexOf("Featured Module") && html.includes("Open the guides"), { print: v.indexOf("Print a guide"), featured: v.indexOf("Featured Module") })
    } else check("B7 the Academy page renders", false, PAGE.__err)
  }

  // ═══ C. VIDEOS ═══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · Videos: the card shows the script's own opening; titles wrap; filters fill the width; the AI Videos card is one line")
  {
    const SS = await load("lib/video/script-structure.ts")
    const excerpt = fn(SS, "scriptCardExcerpt")
    if (excerpt) {
      const title = "December in Port Wren: what buyers are seeing"
      const a = excerpt(title, `${title}. Inventory rose for the third month in a row. Here is what that means for an offer this week.`, 150)
      const keep = excerpt("Three costs first-time buyers forget", "Most buyers budget for the down payment and stop there. Closing costs run two to five percent.", 150)
      const longBody = "I help families on the coast find the right home and the right price, ".repeat(5).trim()
      const long = excerpt("Meet Jordan", "Meet Jordan. " + longBody, 100)
      const kept = long.slice(0, -1)
      const short = excerpt("Meet Jordan", "Meet Jordan. I sell homes on the coast.", 150)
      const only = excerpt("Meet Jordan", "Meet Jordan.", 150)
      check("C1 NEGATIVE (red at base) — the excerpt starts AFTER a first sentence that only restates the title", a === "Inventory rose for the third month in a row. Here is what that means for an offer this week.", a)
      check("C1 POSITIVE a script that does not open on its title keeps its first sentence; a short one carries no \"…\"; a title-only script is not emptied",
        keep.startsWith("Most buyers budget") && short === "I sell homes on the coast." && only === "Meet Jordan.", { keep, short, only })
      check("C1 POSITIVE a long script is cut at a word boundary, within the limit, with one \"…\"",
        long.endsWith("…") && long.length <= 101 && longBody.startsWith(kept) && /[\s,;:.]/.test(longBody.charAt(kept.length)) && !/[\s,]$/.test(kept) && (long.match(/…/g) ?? []).length === 1, long)
      // FIXTURE NOTE control: the preview fixture's three scripts share one body after their titles, so their excerpts stay alike
      // until the integrator seeds distinct bodies — the screen now shows each script's real opening, whatever it is.
      const fx = (t: string) => excerpt(t, `${t}. Open on the marina, then the three points in plain words, then how to reach me.`, 150)
      check("C1 CONTROL (fixture note) identical fixture bodies stay identical after the title — the screen does not invent a hook", fx("Meet Jordan Reyes, Coastline Collective") === fx("Three costs first-time buyers forget"))
    } else check("C1 scriptCardExcerpt exists (lib/video/script-structure.ts)", false, SS.__err ?? absent("scriptCardExcerpt"))

    const LIB = code("app/dashboard/videos/library/page.tsx")
    const RAW_SLICE = /\{\s*script\.script_content\.slice\(0,\s*\d+\)\s*\}\.\.\./
    check("C2 POSITIVE CONTROL the finder flags the base excerpt expression", RAW_SLICE.test("{script.script_content.slice(0, 150)}..."))
    check("C2 NEGATIVE (red at base) — the grid and the list show scriptCardExcerpt, not the raw first N characters plus \"...\"",
      LIB.length > 0 && !RAW_SLICE.test(LIB) && (LIB.match(/scriptCardExcerpt\(script\.title,\s*script\.script_content,\s*\d+\)/g) ?? []).length === 2)
    const CLIPPED_TITLE = /<h3 className="[^"]*\b(?:line-clamp-1|truncate)\b[^"]*">\s*\{script\.title\}/
    check("C3 POSITIVE CONTROL the finder flags a clipped script title", CLIPPED_TITLE.test('<h3 className="font-medium text-foreground mb-2 line-clamp-1">\n{script.title}') && CLIPPED_TITLE.test('<h3 className="font-medium text-foreground truncate">{script.title}'))
    check("C3 NEGATIVE (red at base) — script titles wrap in the grid and the list", LIB.length > 0 && !CLIPPED_TITLE.test(LIB) && (LIB.match(/\{script\.title\}/g) ?? []).length >= 2)
    const triggers = [...LIB.matchAll(/<SelectTrigger className="([^"]*)">/g)].map((m) => m[1])
    check("C3 NEGATIVE (red at base) — below md the three filter selects fill the width (w-full, md:w-[180px]); no fixed 180 px box at 390",
      triggers.length === 3 && triggers.every((c) => /(^|\s)w-full(\s|$)/.test(c) && /(^|\s)md:w-\[180px\](\s|$)/.test(c) && !/(^|\s)w-\[180px\](\s|$)/.test(c)), triggers)
    check("C3 NEGATIVE (red at base) — the filter card and the four stat cards carry no dead padding (py-0); the stats row does not stretch the AI Videos card",
      /<Card className="mb-6 py-0">/.test(LIB) && (LIB.match(/<Card className="py-0">\s*<CardContent className="p-4">/g) ?? []).length >= 4 && /grid items-start gap-4 lg:grid-cols-3/.test(LIB))
    check("C3 the AI Videos card is told the approved-script count", /<VideosDashboard approvedScripts=\{stats\.approved\} \/>/.test(LIB))

    const VD_FILE = "app/components/features/video/VideosDashboard.tsx"
    const VD = await load(VD_FILE)
    if (fn(VD, "VideosDashboard")) {
      // state by call order: 0 in progress, 1 recent, 2 views, 3 loading, 4 loadError (the same positions at base)
      const none = seeded(VD_FILE, { 3: false }, h(VD.VideosDashboard, { approvedScripts: 1 }))
      const noneZero = seeded(VD_FILE, { 3: false }, h(VD.VideosDashboard, { approvedScripts: 0 }))
      const made = seeded(VD_FILE, { 1: [{ id: "v1", title: "Spring market tour", video_type: "market_update", status: "completed", created_at: "2026-12-10T12:00:00Z" }], 3: false }, h(VD.VideosDashboard, { approvedScripts: 1 }))
      const failedRead = seeded(VD_FILE, { 3: false, 4: true }, h(VD.VideosDashboard, { approvedScripts: 1 }))
      const vn = visible(none)
      check("C4 NEGATIVE (red at base) — with no video made the card is ONE line naming the next step (the approved script, a stock presenter and voice or the twin avatar), not \"Views this week — No performance data yet\"",
        /No AI video made yet\. 1 approved script is ready to film — with a stock presenter and voice, or your twin avatar\./.test(vn) && !/Views this week|No performance data yet/.test(vn) && (none.match(/<button\b/g) ?? []).length === 0, vn)
      check("C4 POSITIVE with nothing approved the line says to approve a script first", /Approve a script, then film it with a stock presenter and voice, or your twin avatar\./.test(visible(noneZero)), visible(noneZero))
      const madeName = openTagBefore(made, "Spring market tour", "p")
      check("C4 NEGATIVE (red at base) — a made video is named by its title (ai_video_projects has no project_name), the name wraps (no truncate), and the views row says \"to date\"",
        /Spring market tour/.test(visible(made)) && madeName.length > 0 && !classTokens(madeName).includes("truncate") && /Views to date/.test(visible(made)) && !/Views this week/.test(visible(made)), { name: madeName, v: visible(made) })
      check("C4 POSITIVE a refused read shows the could-not-load row, not the next-step line", /Could not load video data/.test(visible(failedRead)) && !/No AI video made yet/.test(visible(failedRead)), visible(failedRead))
    } else check("C4 VideosDashboard loads", false, VD.__err)
    const VDT = tokens(VD_FILE)
    const VIEWS_QUARTER = /totalViews\s*\/\s*4\b/
    check("C4 POSITIVE CONTROL the finders flag the base shapes (views/4, project_name)", VIEWS_QUARTER.test("Math.round(totalViews / 4)") && /\.project_name\b/.test("video.project_name"))
    check("C4 NEGATIVE (red at base) — no views/4 \"this week\" figure and no project_name read in the card's code", VDT.length > 0 && !VIEWS_QUARTER.test(VDT) && !/\.project_name\b/.test(VDT))
    check("C4 every read in the card destructures its error (a refused read is said, never \"no data yet\")",
      ["inProgressError", "recentError", "viewerError", "perfError"].every((e) => new RegExp(`error:\\s*${e}\\b`).test(VDT)) && /setLoadError\(!!refused\)/.test(VDT))
  }

  // ═══ D. SUPPORT ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · Support: My Tickets has a count; the in-app network is not an external reference; no dead band; summaries whole")
  {
    const HC = await load("app/dashboard/help/help-client.tsx")
    if (fn(HC, "HelpCenterClient")) {
      const base = { brokerageName: "Larkhaven Realty Group", supportEmail: "hello@larkhaven.example", supportPhone: "(555) 010-2200", canRaiseWithPlatform: false }
      const article = { id: "k1", source: "article", title: "Setting up your profile and license", excerpt: "Add your license number and photo so your listings and emails carry them.", category: "onboarding", slug: "setting-up", helpfulCount: 12, viewCount: 120 }
      const zero = render(h(HC.HelpCenterClient, { ...base, initialArticles: [article], initialTickets: [], ticketsError: null }))
      const refused = render(h(HC.HelpCenterClient, { ...base, initialArticles: [], initialTickets: [], ticketsError: "permission denied" }))
      const two = render(h(HC.HelpCenterClient, { ...base, initialArticles: [], initialTickets: [{ id: "t1", subject: "a", status: "open" }, { id: "t2", subject: "b", status: "resolved" }], ticketsError: null }))
      const vz = visible(zero)
      check("D1 NEGATIVE (red at base) — the tab says \"My Tickets (0)\" once the tickets were read", /My Tickets \(0\)/.test(vz), vz.slice(0, 200))
      check("D1 POSITIVE two tickets → \"My Tickets (2)\"; over a REFUSED read no number at all (none was counted)",
        /My Tickets \(2\)/.test(visible(two)) && /My Tickets/.test(visible(refused)) && !/My Tickets \(\d+\)/.test(visible(refused)), { two: visible(two).slice(0, 120), refused: visible(refused).slice(0, 120) })
      const ext = vz.indexOf("Helpful external references")
      check("D2 NEGATIVE (red at base) — the Fraud & Trust Network is \"In this workspace\", not listed under \"Helpful external references\"",
        ext > 0 && /In this workspace/.test(vz) && vz.indexOf("Fraud & Trust Network") >= 0 && vz.indexOf("Fraud & Trust Network") < vz.indexOf("Industry Resources") && vz.indexOf("In this workspace") < vz.indexOf("Fraud & Trust Network") && /href="\/dashboard\/fraud-network"/.test(zero),
        { inApp: vz.indexOf("In this workspace"), fraud: vz.indexOf("Fraud & Trust Network"), external: ext })
      const externals = [...zero.matchAll(/<a\b[^>]*target="_blank"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => visible(m[1]))
      check("D3 NEGATIVE (red at base) — no external link borrows the in-app page name \"Market Insights\"; the realtor.com link says it is external",
        externals.length === 4 && !externals.some((t) => /Market Insights/.test(t)) && externals.some((t) => /Real estate news \(external\)/.test(t)), externals)
      const form = zero.indexOf("<form")
      const before = zero.slice(zero.lastIndexOf('data-slot="card"', form), form)
      check("D4 NEGATIVE (red at base) — no dead band above the search box (the card drops py-6, the content pt-6)", form > 0 && /\bpy-0\b/.test(before) && !/\bpt-6\b/.test(before), before.slice(0, 200))
      const excerptTag = openTagBefore(zero, "Add your license number", "p")
      check("D4 NEGATIVE (red at base) — an article summary is whole on a phone (no unconditional line-clamp; two lines from sm up)",
        excerptTag.length > 0 && !/(^|[\s"])line-clamp-\d/.test(excerptTag) && /sm:line-clamp-2/.test(excerptTag), excerptTag)
    } else check("D the help client renders", false, HC.__err)
    const label = fn(HC, "myTicketsTabLabel")
    check("D1 the tab label is one pure rule (myTicketsTabLabel)", !!label && label(0, false) === "My Tickets (0)" && label(3, false) === "My Tickets (3)" && label(0, true) === "My Tickets", label ? null : absent("myTicketsTabLabel"))
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_FQ6_PASS" : "WAVE159_FQ6_FAIL")
  console.log("BLIND SPOTS: rendered under react-dom/server — no browser, no layout engine, no click, no effect: widths (390 / 768 / 1280 /")
  console.log("  1440), wrapping, occlusion and the blank band are judged from the classes the components emit, not from pixels; the")
  console.log("  independent re-capture is the measurement. Client state set in an effect is SEEDED by useState call order (the Academy")
  console.log("  page, the ranking row, the AI Videos card). The database is an in-memory client (eq / in / limit only; every other filter")
  console.log("  passes rows through), so RLS on the users embed is not exercised — an unreadable author falls to the brokerage line by")
  console.log("  construction (B1/B2). The video library page and the coaching page's stretch-to-sidebar are judged on comment-stripped")
  console.log("  source / class tokens; the capture harness's tall viewport (scripts/preview/capture.ts) is cross-lane and not judged here.")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error("wave159-fq6-guard crashed:", e); console.log("WAVE159_FQ6_FAIL"); process.exit(1) })
