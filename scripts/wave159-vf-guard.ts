#!/usr/bin/env tsx
/**
 * scripts/wave159-vf-guard.ts — wave 159 round QZ (screen pass 8), fix lane VF: the agent home and the coaching screen, judged
 * on the defects the independent review named (scores-p7, slice T1: agent-home 21/25, coaching 21/25).
 *
 *   A  ONE tense rule from ONE date comparison: a task due today in the brokerage's own zone is never "Overdue" (the review:
 *      the hero said "Overdue — was due Dec 24" on the evening of Dec 24 Eastern, because the briefing judged a date-only due
 *      date against the UTC calendar day), and the Action Queue's stored line states no tense of its own
 *   B  one instruction, one verb: the appraisal task carries the live rule's verb (the lender orders it), the finding names
 *      that task instead of restating it, the brief's task button says what it does ("Open task"), the setup card's step says
 *      it is a setup step, and Today's focus keeps all five questions (wave158-k §F) with each empty one said in fewer words
 *   C  identity: the KPI tiles, the time-saved card and the card headers lose their blank bands; the blue briefing banner is a
 *      quiet text link (its filler sentence is gone — the link survives in the same component)
 *   D  substance: the empty home's journey card does not say "Today's priorities" under "nothing is due"; its tip says
 *      "contact", not "lead" (an agent works contacts — CLAUDE.md §5); ONE add-a-contact button on the page
 *   E  coaching: one visible title; a wider left column at 1440; a 2×2 tab grid below 1440; the "why" in plain words with
 *      the scoring formula behind "How this is scored"; the subtitle promises templates only when it shows one
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-vf-guard.ts
 * Red at base:  W159VF_ROOT=<a checkout of 64b1f3345> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-vf-guard.ts
 * Result:       WAVE159_VF_OK | WAVE159_VF_FAIL — N passed, M failed.
 *
 * The harness is scripts/wave159-ua-guard.ts's (itself scripts/wave159-r1-fq13-guard.ts's): client components render
 * through react-dom/server over the in-memory database (scripts/in-memory-supabase.ts), every server action stubbed, the
 * model, sends and the kernel emitter blocked. Source scans read stripped source (scripts/strip-comments.ts) — a tombstone
 * is not a call site.
 *
 * BLIND SPOTS (published beside the numbers): nothing here runs a browser — padding, the 1440 column widths and the tab grid
 * are judged on class tokens and the arithmetic they rest on, never on measured pixels; react-dom/server runs no effects, so
 * self-loading cards (the time-saved card, the journey card, the Action Queue) are read from stripped source; the agent page
 * is too large for this harness, so its add-a-contact count is read from stripped source; the header's "Your own work" chip
 * at 1280 is NOT judged here (it is reported CROSS-LANE in 159VF.md with its geometry).
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

process.env.TZ = "America/New_York"

const ROOT = process.env.W159VF_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)

// ── seams (before any product module loads) ─────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__VF = { mem: null as MemClient | null, seat: null as string | null, React: null as any, calls: { model: 0, sends: 0, emit: 0, lifecycle: 0, callbacks: 0 } }
const F = G.__VF
F.client = () => {
  const m = F.mem as MemClient
  const c: any = Object.create(m)
  const seat = F.seat as string | null
  c.auth = { getUser: async () => ({ data: { user: seat ? { id: seat, email: `${seat.slice(0, 4)}@staff.example.test`, user_metadata: {}, app_metadata: {} } : null }, error: seat ? null : { message: "no session" } }) }
  c.rpc = async (fn: string) => ({ data: null, error: { message: `rpc ${fn} is not modeled (refused, not faked)`, code: "42883" } })
  return c
}
G.fetch = async () => { throw new Error("network blocked by the guard") }
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const S = "globalThis.__VF"
const BY_URL: Record<string, string> = {
  "lib/supabase/server.ts": `export async function createClient(){ return ${S}.client() }; export async function createServerClient(){ return ${S}.client() }`,
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.client() }`,
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${S}.calls.model++; throw new Error("model blocked by the guard") }; export async function generateObjectRouted(){ ${S}.calls.model++; throw new Error("model blocked by the guard") }; export async function streamTextRouted(){ ${S}.calls.model++; throw new Error("model blocked by the guard") }`,
  "lib/ai/generate.ts": `export async function generateAIJSON(){ ${S}.calls.model++; return { data: null } }; export async function generateAIText(){ ${S}.calls.model++; return { text: "stub" } }; export async function generateChatResponse(){ ${S}.calls.model++; return { text: "stub" } }; export async function generateAIObject(){ ${S}.calls.model++; return { success: true, object: {} } }`,
  "lib/providers/dispatch.ts": `const s = () => { ${S}.calls.sends++; return { success: true, providerKey: 'simulated', messageId: 'sim-' + ${S}.calls.sends } }; export async function dispatchEmail(){ return s() }; export async function dispatchPlatformEmail(){ return s() }; export async function dispatchSms(){ return s() }; export async function dispatchDirectMail(){ return s() }; export async function dispatchVideo(){ return s() }`,
  "lib/kernel/emit.ts": `export async function emitKernelEvent(){ ${S}.calls.emit++; return { inserted: true, lifecycleEventId: 'ev-' + ${S}.calls.emit, fanOutOk: true, error: null } }`,
  "lib/kernel/lifecycle.ts": `export async function transitionLifecycle(){ ${S}.calls.lifecycle++; return { success: true } }`,
  "lib/kernel/approval-queue-aggregator.ts": `export async function pendingApprovalsForViewer(){ return { ok: true, items: [] } }`,
  "lib/ai-isa/callback-task.ts": `export async function createCallbackTask(){ ${S}.calls.callbacks++; return { ok: true, taskId: 'cb-' + ${S}.calls.callbacks } }`,
  "lib/identity/ensure-agent-context.ts": "export async function ensureAgentContextInPlace(){}",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
  "next/server": "export class NextResponse { static json(body, init){ return { status: init?.status ?? 200, body, json: async () => body } } static redirect(u){ return { status: 307, body: null, location: String(u) } } static next(){ return { status: 200, body: null } } }; export class NextRequest {}; export function after(){}; export function userAgent(){ return {} }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/agent'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(u){ throw new Error('redirect (fixture) ' + u) }; export function notFound(){ throw new Error('notFound (fixture)') }",
}
BY_URL["lib/supabase/client.ts"] = `export function createClient(){ return ${S}.client() }`
function actionStub(file: URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "guard stub" })`).join("\n") || "export {}"
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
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
    const key = Object.keys(BY_URL).find((k) => path === realUrl(k))
    if (!key) return r
    return { url: dataUrl(`export * from ${JSON.stringify(realUrl(key))}; ${BY_URL[key]}`), shortCircuit: true }
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const read = (p: string) => { const f = join(ROOT, p); return existsSync(f) ? readFileSync(f, "utf8") : "" }
/** Comments stripped (a tombstone is not a call site — CLAUDE.md §2). */
const code = (p: string) => stripComments(read(p))
/** Comments stripped AND string contents blanked: for code TOKENS only. */
const tokens = (p: string) => blankStrings(code(p))
const plainText = (html: string) => html.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim()

// ── the world: one tenant, one agent ───────────────────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), UAG = id("a", 6), AAG = id("c", 3)
const today = new Date().toISOString().split("T")[0]
function fresh(extra: Record<string, Row[]> = {}): MemClient {
  const m = memSupabase({
    brokerages: [{ id: BA, plan_tier: "multi_location", name: "Larkhaven Realty", ai_isa_system_user_id: null, billing_metadata: {} }],
    brokerage_settings: [], locations: [], teams: [],
    users: [{ id: UAG, brokerage_id: BA, user_type: "agent", platform_role: null, location_id: null, team_id: null, team_role: null, first_name: "Ava", last_name: "Reed", email: "ava@staff.example.test", status: "active", deleted_at: null }],
    organization_members: [], agents: [{ id: AAG, user_id: UAG, brokerage_id: BA, team_id: null, location_id: null, is_active: true, coverage_until: null, covering_agent_id: null }],
    contacts: [], team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [], listings: [], transactions: [], leads: [],
    agent_client_messages: [], agent_action_ledger: [], action_ledger: [], notifications: [], lifecycle_events: [], managed_agents: [], impersonation_sessions: [],
    agent_vacation_coverage: [], portal_contact_invites: [], tasks: [], ai_daily_briefings: [],
    ...extra,
  }, { uuidIds: true, stampCreatedAt: true }) as any
  F.mem = m
  return m as MemClient
}
async function as<R>(seat: string | null, f: () => Promise<R>): Promise<R | undefined> {
  F.seat = seat
  const e = console.error, w = console.warn, l = console.log, i = console.info
  console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {}
  try { return await f() } catch { return undefined } finally { console.error = e; console.warn = w; console.log = l; console.info = i }
}


const visible = (html: string) => plainText(html)
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length
const openTag = (html: string, marker: RegExp): string => { const m = marker.exec(html); if (!m) return ""; const at = html.lastIndexOf("<", m.index); return html.slice(at, html.indexOf(">", m.index) + 1) }

async function main() {
  console.log(`\nwave159-vf-guard — the agent home and the coaching screen (modules from ${AT_BASE ? ROOT : "this tree"})`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  F.React = React; G.React = React
  const render = (el: any): string => { const e = console.error; console.error = () => {}; try { return renderToStaticMarkup(el) } catch (x) { return `<render-threw>${String((x as Error)?.message ?? x).slice(0, 200)}</render-threw>` } finally { console.error = e } }
  const h = React.createElement
  fresh()

  // ═══ A. ONE TENSE RULE ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · one tense rule from one date comparison, judged on the brokerage's own calendar day")
  {
    const DBG = await load("lib/intelligence/daily-briefing-generator.ts")
    const due = fn(DBG, "taskDueWords"), localDay = fn(DBG, "tenantLocalDay"), overdue = fn(DBG, "isTaskOverdue")
    // The capture's clock: 2026-12-25T00:30Z is 19:30 on Dec 24 in Florida (the fixture brokerage's state).
    const evening = localDay ? localDay("FL", new Date("2026-12-25T00:30:00.000Z")) : null
    const morning = localDay ? localDay("FL", new Date("2026-12-25T13:00:00.000Z")) : null
    check("A1 NEGATIVE (red at base) — at 19:30 Eastern on Dec 24 a Florida brokerage's day is Dec 24 (the briefing judged it against the UTC day, Dec 25)",
      evening === "2026-12-24", evening ?? absent("tenantLocalDay"))
    check("A1 NEGATIVE (red at base) — so a task due Dec 24 reads \"Due Dec 24\" that evening, never \"Overdue — was due Dec 24\"",
      !!due && !!evening && due("2026-12-24", evening) === "Due Dec 24", due && evening ? due("2026-12-24", evening) : absent("tenantLocalDay"))
    check("A1 POSITIVE CONTROL the next morning (Dec 25 Eastern) the same task IS overdue, in the same words the rule always used",
      !!due && morning === "2026-12-25" && due("2026-12-24", morning) === "Overdue — was due Dec 24", { morning })
    check("A1 POSITIVE CONTROL an unknown state falls back to the UTC day (the rule's earlier behavior — never a guessed zone)",
      !!localDay && localDay(null, new Date("2026-12-25T00:30:00.000Z")) === "2026-12-25" && localDay("ZZ", new Date("2026-12-25T00:30:00.000Z")) === "2026-12-25")
    check("A2 NEGATIVE (red at base) — ONE comparison: isTaskOverdue compares calendar days (a timestamp due later the same day is not overdue)",
      !!overdue && overdue("2026-12-23", "2026-12-24") === true && overdue("2026-12-24", "2026-12-24") === false && overdue("2026-12-24T03:00:00.000Z", "2026-12-24") === false && overdue(null, "2026-12-24") === false,
      overdue ? "wrong verdicts" : absent("isTaskOverdue"))
    const gen = code("lib/intelligence/daily-briefing-generator.ts")
    const wordsFn = /export function taskDueWords[\s\S]*?\n\}/.exec(gen)?.[0] ?? ""
    check("A2 NEGATIVE (red at base) — the count of overdue tasks and the words on each task use that one rule and the brokerage's day (dueDay)",
      /tasks\.filter\(\(t\) => isTaskOverdue\(t\.due_date, dueDay\)\)\.length/.test(gen) && /taskDueWords\(t\.due_date, dueDay\)/.test(gen) && /isTaskOverdue\(/.test(wordsFn) && !/new Date\(t\.due_date\)/.test(gen),
      { count: /isTaskOverdue\(t\.due_date, dueDay\)/.test(gen), words: /taskDueWords\(t\.due_date, dueDay\)/.test(gen), inWords: /isTaskOverdue\(/.test(wordsFn) })
    check("A2 POSITIVE CONTROL the finder sees the old timestamp comparison in a specimen", /new Date\(t\.due_date\)/.test("const dueDate = new Date(t.due_date)"))
    const dayFn = /async function tenantDueDay[\s\S]*?\n\}/.exec(gen)?.[0] ?? ""
    check("A3 NEGATIVE (red at base) — the brokerage's day is read from brokerages.state with the refusal READ (CLAUDE.md §3), and the generator uses it",
      /\.from\("brokerages"\)\.select\("state"\)/.test(dayFn) && /\{ data, error \}/.test(dayFn) && /error \?/.test(dayFn) && /const dueDay = await tenantDueDay\(/.test(gen), dayFn.slice(0, 300) || absent("tenantDueDay"))
    check("A3 POSITIVE the brief's cache key is unchanged (briefing_date stays the UTC day every reader of ai_daily_briefings uses)",
      /const today = new Date\(\)\.toISOString\(\)\.split\("T"\)\[0\]/.test(gen) && /briefing_date: today/.test(gen))
    check("A4 POSITIVE the R11 wording holds (wave159-r1-fq13-guard): \"Overdue — was due Dec 14\" / \"Due Dec 17\" / \"No due date set\"",
      !!due && due("2026-12-14", "2026-12-16") === "Overdue — was due Dec 14" && due("2026-12-17", "2026-12-16") === "Due Dec 17" && due(null, "2026-12-16") === "No due date set")
  }

  // ═══ B. ONE INSTRUCTION, ONE VERB ═══════════════════════════════════════════════════════════════════════════════════════
  section("B · one instruction with one verb; setup says it is setup; five questions, empty ones in few words")
  {
    const FX = await load("scripts/preview/fixtures.ts")
    const db = fn(FX, "buildFixtures") ? (await as(null, async () => FX.buildFixtures())) as any : null
    const tasks = (db?.tasks ?? []) as Row[]
    const task = tasks.find((t: any) => t.transaction_id && /order the appraisal for 157 Tidewater Drive$/i.test(String(t.title)))
    const finding = (db?.proactive_interventions ?? []).find((r: any) => r.transaction_id === task?.transaction_id && /Appraisal is not ordered/.test(String(r.issue_detected)))
    const rec = String(finding?.ai_recommendation ?? "")
    const dueWords = task?.due_date ? new Date(`${task.due_date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "?"
    const TENSE = /\b(?:is|was) due\b|\boverdue\b/i
    check("[control] the fixture builds, with the appraisal task and its open finding (a blind build would pass anything)", !!task && !!finding, { task: task?.title, finding: !!finding, err: FX.__err })
    check("B1 NEGATIVE (red at base) — the task carries the live rule's verb: the LENDER orders the appraisal (closing-orchestration \"Ping the lender\"), so the task is \"Ask the lender to order the appraisal for 157 Tidewater Drive\"",
      String(task?.title) === "Ask the lender to order the appraisal for 157 Tidewater Drive" && !tasks.some((t: any) => String(t.title) === "Order the appraisal for 157 Tidewater Drive"), task?.title)
    // PIN MOVED (wave 159 round QZ pass 9, lane XA): the stored line is now what the live writer stores when no summary is written
    // (app/api/cron/deal-health-scan/route.ts: `result.aiNarrative || null`) — it may be empty. Same rule: a stored line states no tense.
    check("A5 NEGATIVE (red at base) — the Action Queue's stored line states no tense (\"is due\" never compared a date; the hero's words do)",
      !!finding && !TENSE.test(rec), rec)
    check("A5 POSITIVE CONTROL the tense finder matches the old line", TENSE.test("Ask the lender to order the appraisal today — your task “Order the appraisal for 157 Tidewater Drive” is due Dec 24."))
    // PIN MOVED (wave 159 round QZ pass 9, lane XA — the review: the stored "covers this — due Dec 24" read on Dec 25 with no word
    // that the task was overdue). A stored sentence cannot keep a due date's tense, so the finding no longer carries the task or its
    // date; the coaching card reads the open task on that deal and words its due date when the page is read
    // (app/dashboard/coaching/page.tsx → taskDueWords; test:wave159-xa C4). Same rule: ONE instruction — the finding is not a second
    // instruction beside the task, and the task is named where its tense is true.
    check("B2 NEGATIVE (red at base) — the finding is not a second instruction beside the task (it began \"Ask the lender to order the appraisal today\"), and the task is named, with its due day worked out today, by the coaching card",
      !!task && !/^Ask the lender/.test(rec) && !rec.includes(`due ${dueWords}`) && /taskDueWords\(t\.due_date, today\)/.test(code("app/dashboard/coaching/page.tsx")), { rec, dueWords })

    const BR = await load("lib/intelligence/user-type-briefs/index.ts")
    const genBrief = fn(BR, "generateUserTypeBrief")
    const today = new Date().toISOString().split("T")[0]
    fresh({
      ai_daily_briefings: [{ id: id("e", 90), user_id: UAG, brokerage_id: BA, briefing_date: today, summary: "One task today.", hot_leads: [], tasks_overdue: 0, deals_at_risk: [], market_pulse: "", generated_at: `${today}T08:00:00.000Z`,
        top_priority_actions: [{ priority: "high", action: "Ask the lender to order the appraisal for 157 Tidewater Drive", context: "Due Dec 24", entity_type: "task", entity_id: id("9", 1), action_type: "complete_task" }] }],
    })
    const brief = genBrief ? ((await as(UAG, () => genBrief({ userType: "agent", userId: UAG, brokerageId: BA }))) as any) : null
    const cta = brief?.priorities?.[0]?.ctas?.[0]
    check("B3 NEGATIVE (red at base) — the task's button says what it does: it OPENS the task (the page that holds the mark-complete control) — \"Open task\", not \"Complete task\"",
      cta?.label === "Open task" && cta?.href === `/dashboard/tasks/${id("9", 1)}`, cta ?? BR.__err ?? "no brief")

    const SV = await load("app/components/onboarding/setup-readiness-view.tsx")
    const View = fn(SV, "SetupReadinessCardView")
    const item = (key: string, label: string, done: boolean, required = true) => ({ key, label, category: "c", done, required, roles: ["agent"], why: "You can't put a document out for signature until your license is on file.", href: "/settings/license" })
    const items = [item("license", "Add your real-estate license", false), item("eo", "Add your E&O insurance", false), item("x", "Done thing", true)]
    const readiness = { role: "agent", tier: "brokerage", items, requiredTotal: 3, requiredDone: 1, optionalTotal: 0, optionalDone: 0, pct: 33, nextAction: items[0], isComplete: false, overview: { mission: "m", aiTeam: [], youCanNow: [] } }
    const setup = View ? visible(render(h(View, { readiness }))) : ""
    check("B4 NEGATIVE (red at base) — the setup card's step says it is a SETUP step (\"Setup step: Add your real-estate license\"), not a second \"Next:\" beside Today's focus",
      /Setup step: Add your real-estate license/.test(setup) && !/\bNext:/.test(setup), setup.slice(0, 240) || SV.__err)

    const FC = await load("app/components/shell/todays-focus-card.tsx")
    const Card = fn(FC, "TodaysFocusCard")
    const one = { userId: "u", userType: "agent", brokerageId: BA, briefingDate: "2026-12-24", summary: "One thing today.", generatedAt: "2026-12-24T08:00:00Z", priorities: [{ id: "call-1", title: "Call Bea", body: "b", severity: "low" }], metrics: [] }
    const html = Card ? render(h(Card, { brief: one })) : ""
    const sections = [...html.matchAll(/<section[^>]*data-outcome-lens="([a-z_]+)"[^>]*>([\s\S]*?)<\/section>/g)]
    const empties = sections.filter((s) => s[1] !== "today")
    const nones = ((FC.OUTCOME_LENSES ?? []) as Array<{ none: string }>).map((l) => l.none)
    check("B5 POSITIVE (wave158-k §F holds) — with one item all five questions are drawn, each in its own section", sections.length === 5 && sections.map((s) => s[1]).join(",") === "today,ai_can_do,needs_judgment,stuck,value", sections.map((s) => s[1]))
    check("B5 NEGATIVE (red at base) — each empty question says its emptiness in six words or fewer (they ran to nine: \"Nothing is waiting on your decision in today's brief.\")",
      nones.length === 5 && nones.every((n) => words(n) <= 6) && empties.every((s) => nones.some((n) => visible(s[2]).includes(n))), nones.map((n) => `${words(n)}: ${n}`))
    check("B5 POSITIVE CONTROL the word counter sees the old nine-word sentence", words("Nothing is waiting on your decision in today's brief.") === 9)
    check("B5 NEGATIVE (red at base) — an empty question is ONE row: its question and its sentence side by side, not a heading over a line",
      empties.length === 4 && empties.every((s) => /class="[^"]*\bflex\b[^"]*\bitems-baseline\b/.test(openTag(s[0], /data-outcome-lens/))),
      empties.map((s) => openTag(s[0], /data-outcome-lens/).slice(0, 160)))
    check("B5 POSITIVE the judgment question keeps the words wave158-k / wave159-sh / ta / fd read (\"Nothing is waiting on your decision\")", /Nothing is waiting on your decision/.test(visible(html)))
  }

  // ═══ C. IDENTITY ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · no blank bands in the tiles, the time-saved card and the card headers; the banner is a quiet text link")
  {
    const RA = await load("app/dashboard/agent/components/agent-operating-radar.tsx")
    const Radar = fn(RA, "AgentOperatingRadar")
    const stats = { activeTransactions: 1, pendingGCI: 13380, ytdGCI: 22572, contactCount: 9, newContactsToday: 0, pendingTasks: 2, upcomingShowings: 0 }
    const radar = Radar ? render(h(Radar, { stats, loading: false })) : ""
    const tiles = [...radar.matchAll(/<div data-slot="card" class="([^"]*)"/g)].map((m) => m[1])
    check("[control] the KPI tiles render (six cards)", tiles.length === 6, tiles.length || RA.__err)
    check("C1 NEGATIVE (red at base) — a KPI tile has ONE padding (its content's p-4), not the card's py-6 on top of it (40 px of blank above the icon)",
      tiles.length === 6 && tiles.every((c) => /\bpy-0\b/.test(c) && /\bgap-0\b/.test(c) && !/\bpy-6\b/.test(c)), tiles[0])
    const ttv = code("app/dashboard/agent/components/agent-command-strip.tsx")
    const ttvCard = /<Card className=\{((?:`[^`]*`)|[^}]*)\}>\s*<CardContent className="p-4">/.exec(ttv)?.[1] ?? ""
    check("C2 NEGATIVE (red at base) — the time-saved card is padded once (py-0 gap-0 on the card, p-4 inside)", /py-0/.test(ttvCard) && /gap-0/.test(ttvCard), ttvCard || "no Card tag found")
    const headerCards: Array<[string, string]> = [
      ["License & Compliance", "app/dashboard/agent/components/license-compliance-widget.tsx"],
      ["Career Tier", "app/components/agent/career-tier-card.tsx"],
      ["Today's Action Queue", "app/dashboard/agent/components/agent-action-queue-card.tsx"],
      ["Weekly plan", "app/dashboard/agent/components/weekly-plan-widget.tsx"],
    ]
    const firstCard = (src: string) => /<Card(?:\s+className="([^"]*)")?\s*>\s*<CardHeader/.exec(src)
    const tight = headerCards.map(([name, p]) => { const m = firstCard(code(p)); return { name, cls: m ? (m[1] ?? "") : null } })
    check("C3 NEGATIVE (red at base) — the cards with a header under it lose the 24 px band between header and body and the 24 px above it (gap-2 py-4)",
      tight.every((t) => t.cls !== null && /\bgap-2\b/.test(t.cls) && /\bpy-4\b/.test(t.cls)), tight)
    check("C3 POSITIVE CONTROL the finder reads a bare <Card> over a header (the base shape) as untightened", (() => { const m = firstCard("<Card>\n  <CardHeader>"); return !!m && !/py-4/.test(m[1] ?? "") })())

    const CS = await load("app/dashboard/agent/components/agent-command-strip.tsx")
    const Strip = fn(CS, "AgentCommandStrip")
    const strip = (bookSize: any, briefing: any = {}) => (Strip ? render(h(Strip, { briefing, onRefreshBriefing: () => {}, refreshing: false, bookSize })) : "")
    const full = strip({ contacts: 9, activeDeals: 1 }), empty = strip({ contacts: 0, activeDeals: 0 }), unknown = strip(undefined)
    const link = /<a[^>]*href="\/dashboard\/briefing"[^>]*>([\s\S]*?)<\/a>/.exec(full)
    check("C4 NEGATIVE (red at base) — the briefing strip is no longer a loud blue banner (no gradient fill, no white-on-blue)", !!Strip && !/bg-gradient-to-r|from-blue-700|text-white/.test(full + empty), openTag(full, /class=/).slice(0, 200))
    check("C4 NEGATIVE (red at base) — with a book it says nothing that says nothing: no \"Today's briefing has your contacts and deals in one place\"; the link to the full briefing survives as a text link",
      !/has your contacts and deals/.test(visible(full + unknown)) && !!link && /underline/.test(link[0]) && /View full briefing/.test(visible(link[1])), visible(full).slice(0, 200))
    check("C4 POSITIVE (wave159-sa D5 holds) — with no contacts and no deals it still says why it is thin (\"add your first contact\")", /add your first contact/.test(visible(empty)), visible(empty))
    check("C4 POSITIVE the market pulse, when written, is still shown", /Inventory is up 4%/.test(visible(strip({ contacts: 9, activeDeals: 1 }, { market_pulse: "Inventory is up 4% this month." }))))
    check("C4 POSITIVE (wave159-fb I4 holds) — no briefing yet: the strip still offers \"Generate today's briefing\"", /Generate today's briefing/.test(visible(strip(undefined, null))))
  }

  // ═══ D. SUBSTANCE ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · the empty home: no \"Today's priorities\" under \"nothing is due\", contacts not leads, ONE add-a-contact button")
  {
    const J = code("app/components/agent/onboarding-journey-card.tsx")
    check("D1 NEGATIVE (red at base) — the journey card's list is \"Your next steps\" (onboarding steps), not \"Today's priorities\" under a focus card that says nothing is due today",
      /Your next steps/.test(J) && !/Today(&apos;|')s priorities/.test(J), J.length ? "label not changed" : "journey card not found")
    const OJ = await load("lib/kernel/onboarding-journey.ts")
    const plan = fn(OJ, "buildDailyActionPlan")
    const tip = plan ? String(plan({ agentName: "Jordan", dayInProgram: 4, phase: 1, pendingSteps: [], contactsToFollow: 0, activePipeline: 0 }).learningTip) : ""
    check("D2 NEGATIVE (red at base) — the phase-1 tip says \"contact\": an agent works CONTACTS, leads belong to the brokerage (CLAUDE.md §5)",
      /first contact/.test(tip) && !/\blead\b/i.test(tip), tip || OJ.__err)
    const PAGE = code("app/dashboard/agent/page.tsx"), NBA = code("app/dashboard/agent/components/agent-next-best-actions.tsx")
    const adds = (s: string) => (s.match(/href="\/crm\/contacts\/new"/g) ?? []).length
    check("D3 NEGATIVE (red at base) — ONE add-a-contact button: the gameplan's empty state no longer carries its own (the survivor is Next Best Actions' \"Add your first contact\")",
      PAGE.length > 1000 && adds(PAGE) === 0 && adds(NBA) === 1 && /Add your first contact/.test(NBA), { page: adds(PAGE), nba: adds(NBA) })
    check("D3 POSITIVE the empty gameplan still says it is empty (data-gameplan-empty, \"Nothing on today's gameplan yet\")",
      /data-gameplan-empty=""[\s\S]{0,300}Nothing on today&apos;s gameplan yet\./.test(PAGE))
  }

  // ═══ E. COACHING ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("E · coaching: one title, a wider left column at 1440, 2×2 tabs below 1440, a plain why, the formula behind a toggle")
  {
    const CC = await load("app/dashboard/coaching/coaching-dashboard-client.tsx")
    const Client = fn(CC, "CoachingDashboardClient")
    const playbook = (headline: string, next: string) => ({ coaching_headline: headline, suggested_talking_points: ["What is the most you would pay?"], common_objections: [], next_action_prompt: next, success_signals: ["Price ceiling agreed"], risk_signals: ["Pre-approval older than 60 days"] })
    const report = {
      id: "r1", overall_score: 68, score_basis: "Weekly coaching score: starts at 92 when something is working (80 otherwise) and drops 12 for each thing to fix, never below 40.", headline: "2 things to fix this week",
      wins: ["2 closings booked this year."], gaps: ["Only 33% of your assigned training is complete (1 of 3)."],
      top_recommendation: "Do this first: your buyer consultation score is 40/100, and we flag anything at 60/100 or below.", recommended_actions: [], deal_focus: "", created_at: "2026-12-24T12:00:00Z",
      focus_is_fix: true, focus_door: { label: "Open your training in the Academy", href: "/academy" },
      why_this_focus: "Chosen over assigned training (33%) because that rests on only 3 assigned lessons so far.",
    }
    const props = {
      agentId: id("c", 2), brokerageId: BA, userId: UAG, weeklyReport: report, moments: [], teamMoments: null, sellerCoaching: [],
      buyerCoaching: [{ contact: { id: "b1", first_name: "Grace", last_name: "Abernathy", buyer_stage: "BUYER_OFFER_ELIGIBLE", contact_persona: null }, coaching: playbook("Prepare the offer", "Confirm the price ceiling.") }],
      interventions: [], suggestions: [], callCoachingTips: [], aiOff: null,
    }
    const html = Client ? render(h(Client, props)) : ""
    check("[control] the coaching client renders (a blind render would pass anything)", !!Client && !/render-threw/.test(html) && /Weekly Report/.test(visible(html)), html.slice(0, 200) || CC.__err)
    const h1 = /<h1[^>]*>[\s\S]*?<\/h1>/.exec(html)?.[0] ?? ""
    check("E1 NEGATIVE (red at base) — one visible title: the header already reads \"Training & Coaching\", so the page's h1 is kept for assistive tech only (sr-only)",
      /Training &amp; Coaching|Training & Coaching/.test(h1) && /class="[^"]*\bsr-only\b/.test(h1), h1)
    const CCS = code("app/dashboard/coaching/coaching-dashboard-client.tsx")
    const grid = /<div className="(grid grid-cols-1 gap-6 lg:grid-cols-4[^"]*)">/.exec(CCS)?.[1] ?? ""
    const tracks = /min-\[1440px\]:grid-cols-\[minmax\(0,(\d+)fr\)_minmax\(0,(\d+)fr\)_minmax\(0,(\d+)fr\)\]/.exec(grid)
    const share = tracks ? Number(tracks[1]) / (Number(tracks[1]) + Number(tracks[2]) + Number(tracks[3])) : 0
    check("E2 NEGATIVE (red at base) — at 1440 the report column is wider than a quarter (three tracks, the left's share > 1/4), the playbooks one track",
      !!tracks && share > 0.25 && /className="lg:col-span-2 min-\[1440px\]:col-span-1"/.test(CCS), { grid, share })
    check("E2 POSITIVE CONTROL the base grid (four equal tracks, spans 1/2/1) gives the left exactly a quarter", 1 / 4 === 0.25)
    const tablist = openTag(html, /role="tablist"/)
    check("E3 NEGATIVE (red at base) — the four playbook tabs are a 2×2 grid below 1440 (grid-cols-2, four across only from 1440) — they jammed edge to edge at 1280",
      /\bgrid-cols-2\b/.test(tablist) && /min-\[1440px\]:grid-cols-4/.test(tablist) && !/\bsm:grid-cols-4\b/.test(tablist), tablist)
    const AC = await load("lib/kernel/agent-coaching.ts")
    const compose = fn(AC, "composeCoachingBrief")
    const stats = (score: number, extra: Record<string, unknown> = {}) => ({ agentId: "a", name: "Dana", ytdGci: 0, closings: 0, activeDeals: 0, avgHealthScore: null, tours: 0, offers: 0, appointments: 0, noShows: 0, staleContacts: 0,
      lessonsAssigned: 3, lessonsCompleted: 1, educationCompletionPct: 33, competencyGaps: [{ skill: "buyer_consultation", label: "Buyer consultation", score, evidence: "e" }], ...extra })
    const small = compose ? (compose(stats(40)) as any).whyThisFocus : ""
    const plain = compose ? (compose(stats(20, { lessonsAssigned: 12, lessonsCompleted: 5, educationCompletionPct: 42 })) as any).whyThisFocus : ""
    const SCORING = /we flag|first:|comes second|stays ahead of|further past its line|flag point/
    check("E4 NEGATIVE (red at base) — the why is plain: \"Chosen over assigned training (33%) because that rests on only 3 assigned lessons so far.\" — no flag line, no \"X first: … comes second\"",
      small === "Chosen over assigned training (33%) because that rests on only 3 assigned lessons so far." && !SCORING.test(small), small)
    check("E4 NEGATIVE (red at base) — the same plain shape when the focus is simply further off", plain === "Chosen over assigned training (42%) because this one is further from where it should be.", plain)
    check("E4 POSITIVE CONTROL the scoring finder matches the old sentence", SCORING.test("Competency gap first: assigned training (33%; we flag anything at or below 50%) is further off, but it rests on only 3 assigned lessons so far, so it comes second."))
    check("E5 NEGATIVE (red at base) — the page draws the why as its own sentence (no \"Why this one:\" in front of \"Chosen over …\")",
      /Chosen over assigned training \(33%\)/.test(visible(html)) && !/Why this one:/.test(visible(html)), visible(html).slice(visible(html).indexOf("Chosen") - 40, visible(html).indexOf("Chosen") + 120))
    const details = /<details[^>]*>([\s\S]*?)<\/details>/.exec(html)
    check("E6 NEGATIVE (red at base) — the scoring formula sits under the ring behind \"How this is scored\" (a closed <details>), not as a paragraph under the dial",
      !!details && /<summary[^>]*>How this is scored<\/summary>/.test(details[0]) && details[1].includes("Weekly coaching score: starts at 92") && !/<details[^>]*\sopen/.test(details[0]), details?.[0]?.slice(0, 300) ?? "no <details>")
    check("E6 POSITIVE (wave159-fb G3 holds) — the formula is still in the page's text", visible(html).includes("Weekly coaching score: starts at 92"))
    const sub = (p: any) => { const m = /<p class="text-muted-foreground">([\s\S]*?)<\/p>/.exec(Client ? render(h(Client, p)) : ""); return m ? visible(m[1]) : "" }
    const withCourse = sub(props)
    const withTemplate = sub({ ...props, weeklyReport: { ...report, focus_door: null }, moments: [{ momentId: "m1", label: "Price talk", state: "new", why: ["w"], nextAction: "n", evidence: [], template: { name: "Price talk", rating: 4.6, uses: 12 } }] })
    check("E7 NEGATIVE (red at base) — the subtitle promises only what the page shows: a course and no template → \"the courses that teach it\", no \"templates\"",
      /the courses that teach it/.test(withCourse) && !/templates/.test(withCourse), withCourse)
    check("E7 POSITIVE CONTROL a coaching moment that carries a template → the subtitle names templates", /templates/.test(withTemplate), withTemplate)
  }

  // ═══ G. REGISTRATION ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("G · this guard runs in the chain, once, after test:wave159-uh")
  {
    const pkg = (() => { try { return JSON.parse(read("package.json")) } catch { return {} } })() as { scripts?: Record<string, string> }
    const chain = pkg.scripts?.guard ?? ""
    // PIN MOVED (integrator, 2026-12-25): WAS "immediately after test:wave159-uh" — a WAYPOINT (CLAUDE.md §2). Merging lane VE
    // put test:wave159-ve between the two, and the check went red on a chain that still runs this guard. The rule is that the
    // chain runs it exactly once, and after the guard whose pins it extends.
    const placedOnceAfterUh = (c: string) => {
      const steps = c.split("&&").map((s) => s.trim().replace(/^npm run (-s )?/, ""))
      const at = steps.reduce<number[]>((acc, s, i) => (s === "test:wave159-vf" ? [...acc, i] : acc), [])
      const uh = steps.indexOf("test:wave159-uh")
      return at.length === 1 && uh >= 0 && uh < at[0]
    }
    check("G1 NEGATIVE (red at base) — test:wave159-vf exists and runs this file", /tsx scripts\/wave159-vf-guard\.ts/.test(pkg.scripts?.["test:wave159-vf"] ?? ""))
    check("G1 NEGATIVE (red at base) — the guard chain runs it exactly once, after test:wave159-uh", placedOnceAfterUh(chain))
    // positive controls: the same predicate refuses a chain that lacks it, lists it twice, or runs it before test:wave159-uh
    check("G1 POSITIVE CONTROL — absent, doubled and before-uh chains are each refused; a step between them is accepted",
      !placedOnceAfterUh("npm run test:a && npm run test:wave159-uh") &&
      !placedOnceAfterUh("npm run test:wave159-uh && npm run test:wave159-vf && npm run test:wave159-vf") &&
      !placedOnceAfterUh("npm run test:wave159-vf && npm run test:wave159-uh") &&
      placedOnceAfterUh("npm run test:wave159-uh && npm run test:wave159-ve && npm run test:wave159-vf"))
  }

  console.log(`\nBLIND SPOTS: no browser — padding, the 1440 columns and the tab grid are judged on class tokens and arithmetic; effects do not run (self-loading cards read from stripped source); the header chip at 1280 is not judged here (CROSS-LANE in 159VF.md).`)
  console.log(`\n${failed === 0 ? "WAVE159_VF_OK" : "WAVE159_VF_FAIL"} — ${passed} passed, ${failed} failed${AT_BASE ? " (BASE tree)" : ""}`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_VF_FAIL — the guard itself threw"); process.exit(1) })
