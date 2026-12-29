#!/usr/bin/env tsx
/**
 * scripts/wave159-fb-guard.ts (npm run test:wave159-fb) — WAVE 159 · ROUND QZ · LANE FB: the agent home and Coaching.
 *
 * WHAT IT PROVES, by driving the product's own modules (never a copy of them) against the repo's one in-memory Supabase
 * stand-in (scripts/in-memory-supabase.ts memSupabase), with the session, the AI provider and the approval queue stubbed:
 *   A. ONE MONEY FOLD — foldOwnCommission; getAgentStats (the home's "YTD Gross" / "Pending Commission" tiles) and
 *      generateAgentScorecards (Coaching's "GCI year-to-date") print the SAME figure for the same agent; a figure nobody
 *      recorded is "—" with its reason, never $0; a refused read says so (fail closed).
 *   B. ONE ACTIVE-DEAL DEFINITION — Deal Intelligence's list, the pipeline summary and the daily brief all mean "in escrow".
 *   C. ONE APPROVALS READ — the agent's brief asks pendingApprovalsForViewer, the helper the banner's route reads.
 *   D. ONE LICENSE STATE — licenseRows: no agent_licenses number → one "Not on file" row with its fix link, no reference.
 *   E. ONE SETUP METER — the agent page mounts the setup card, and the critical meter only takes over once it is done.
 *   F. CAREER TIER — the tier shown is the one the stats earn when the stored column lags; progress is real.
 *   G. COACHING — no activity is NO score; a score says what it measures; the focused gap is stated once; "Add a buyer";
 *      "Mark done", not "Execute"; an empty heading is not drawn.
 *   H. AI UNAVAILABLE IS A TYPED RESULT — generateDailyGameplan / generateWeeklyPlan with no AI key resolve with the reason,
 *      the receipt still settles FAILED, and the success path (positive control) is unchanged.
 *   I. SUBSTANCE — Next Best Actions dedupes by task + deal and leaves out what Today's focus already states; an empty
 *      book says "No contacts yet" with the first step; no second greeting; plurals; the cron wording; NPS last.
 *   J. RESPONSIVE — the class tokens the 360–1440 px fixes rest on (the pixels are the lane's Chromium captures).
 *
 * Red at base:  W159FB_ROOT=<the round-QZ base tree> NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fb-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fb-guard.ts
 * Last lines:   N passed, M failed · WAVE159_FB_PASS | WAVE159_FB_FAIL · BLIND SPOTS
 * Writes nothing to disk.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL, fileURLToPath } from "node:url"
import { join, relative, sep } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase } from "./in-memory-supabase"

const ROOT = process.env.W159FB_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** comments stripped — for copy (JSX text and string literals are kept). */
const code = (f: string) => stripComments(raw(f))
/** comments AND string contents blanked — for scans that look for code tokens only. */
const tokens = (f: string) => blankStrings(stripComments(raw(f)))

// ── seams: modules load from ROOT; the session, the database, the AI provider and a few reads are stubbed ─────────────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the guard's shared stub state (read by data: modules)
const G = globalThis as any
G.__FB = {
  React: null, svc: null, session: null, aiOk: false, aiCalls: 0,
  approvals: { ok: true, items: [] }, approvalSeats: [] as unknown[], briefing: null, competency: { gaps: [] },
  db: () => G.__FB.svc,
}
const S = "globalThis.__FB"
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/agent'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }",
}
const AI_REFUSAL = "AI Gateway API key is not configured"
const AI_OBJECT = "{ weekOverview: { focus: 'Close 7 Bay Rd', keyPriorities: ['appraisal'], expectedOutcomes: ['clear to close'] }, dailyThemes: [], goalProgress: [], transactionFocus: [], prospectingPlan: { targetHours: 5, methods: ['calls'], expectedContacts: 20 }, selfCareTips: [] }"
/** Whole-module stand-ins (the module's exports are exactly these). */
const FULL: Record<string, string> = {
  "lib/supabase/server.ts": `export const createClient = async () => ${S}.db(); export const createServerClient = createClient`,
  "lib/supabase/service.ts": `export const createServiceClient = () => ${S}.db()`,
  "lib/supabase/client.ts": `export const createClient = () => ${S}.db(); export const supabase = new Proxy({}, { get: (_t, p) => ${S}.db()[p] }); export default supabase`,
}
/** One door overridden; every other export is the real module's (`export * from` the real file). */
const PARTIAL: Record<string, string> = {
  "lib/identity/get-agent-context.ts": `export const getAgentContext = async () => ({ ...${S}.session })`,
  "lib/agents/agent-for-user.ts": `export const agentIdForUser = async () => ${S}.session?.agentId ?? null`,
  "lib/usage/check-cap.ts": "export const checkUsageCap = async () => ({ allowed: true })",
  "lib/usage.ts": "export const incrementUsage = async () => {}",
  // The model doors: COUNTED, never live. Default = no AI key configured (the round-QZ console's 500); aiOk = the success path.
  "lib/ai/models.ts": `const turn = () => { ${S}.aiCalls++; if (!${S}.aiOk) throw new Error(${JSON.stringify(AI_REFUSAL)}) }
export const generateTextRouted = async () => { turn(); return { text: "Call Jamie first, then confirm the appraisal.", usage: {} } }
export const generateObjectRouted = async () => { turn(); return { object: ${AI_OBJECT}, usage: {} } }`,
  "lib/ai/generate.ts": `const turn = () => { ${S}.aiCalls++; if (!${S}.aiOk) throw new Error(${JSON.stringify(AI_REFUSAL)}) }
export const generateObject = async () => { turn(); return { object: ${AI_OBJECT}, usage: {} } }
export const bookedGenerateObject = () => generateObject`,
  "lib/ai/resolve-model.ts": "export const resolveModel = (m) => m",
  "lib/intelligence/daily-briefing-generator.ts": `export const generateDailyBriefing = async () => ({ ...${S}.briefing })`,
  "lib/intelligence/user-type-briefs/team-lead.ts": "export const isTeamLead = async () => false",
  "lib/kernel/approval-queue-aggregator.ts": `export const pendingApprovalsForViewer = async (seat) => { ${S}.approvalSeats.push(seat); return ${S}.approvals }`,
  "lib/education/skill-freshness-radar.ts": `export const loadAgentCompetency = async () => ${S}.competency`,
}
/** Server actions this guard DRIVES; every other app/actions file is a stub (nothing in it is called). */
const DRIVEN_ACTIONS = new Set(["app/actions/agents.ts", "app/actions/briefing-actions.ts", "app/actions/copilot.ts", "app/actions/ai-calendar-management.ts", "app/actions/career-tier.ts"])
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
  return a ? pathToFileURL(a).href : pathToFileURL(join(ROOT, spec.slice(2))).href
}
const relOf = (url: string): string | null => {
  if (!url.startsWith("file:")) return null
  const r = relative(ROOT, fileURLToPath(url.split("?")[0]))
  return r.startsWith("..") ? null : r.split(sep).join("/")
}
registerHooks({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- node:module's ResolveHookSync shape (the repo's idiom)
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if (String(ctx?.parentURL ?? "").startsWith("data:")) return r // a stand-in's own `export * from` the real file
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
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a loaded module's namespace, read by name
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- see load
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim()
const occurrences = (s: string, needle: string) => s.split(needle).length - 1
/** Run noisy product code with its console quiet; the lines are kept for a failing check's detail. */
async function quiet<T>(run: () => Promise<T>): Promise<{ value: T | null; threw: string | null; logs: string[] }> {
  const logs: string[] = []
  const saved = { error: console.error, warn: console.warn, log: console.log }
  console.error = console.warn = console.log = (...a: unknown[]) => { logs.push(a.map(String).join(" ").slice(0, 200)) }
  try { return { value: await run(), threw: null, logs } } catch (e) { return { value: null, threw: String((e as Error)?.message ?? e).slice(0, 300), logs } } finally { Object.assign(console, saved) }
}

// ── the fixture: one brokerage, the session agent (Dana) and a peer, Dana's deals as the live rows store them ───────────────
const B = "b159fb00-0000-4000-8000-000000000001"
const U = "a159fb00-0000-4000-8000-000000000011", A = "a159fb00-0000-4000-8000-000000000021"
const U2 = "a159fb00-0000-4000-8000-000000000012", A2 = "a159fb00-0000-4000-8000-000000000022"
const C1 = "c159fb00-0000-4000-8000-000000000031"
const T = (n: number) => `d159fb00-0000-4000-8000-${String(n).padStart(12, "0")}`
const NOW = new Date()
const Y = NOW.getUTCFullYear()
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString()
const SESSION = { isAuthenticated: true, userId: U, agentId: A, brokerageId: B, userType: "agent", role: "agent", teamId: null, isImpersonating: false, email: "dana@fb.test", firstName: "Dana", lastName: "Reyes" }
type Rows = Record<string, Array<Record<string, unknown>>>
function people(): Rows {
  return {
    brokerages: [{ id: B, name: "FB Realty" }],
    users: [
      { id: U, brokerage_id: B, user_type: "agent", platform_role: null, first_name: "Dana", last_name: "Reyes", email: "dana@fb.test" },
      { id: U2, brokerage_id: B, user_type: "agent", platform_role: null, first_name: "Sam", last_name: "Peer", email: "sam@fb.test" },
    ],
    // Dana joined 14 months ago and the stored career_tier still says rookie (the weekly evaluation has not run since).
    agents: [
      { id: A, user_id: U, brokerage_id: B, is_active: true, created_at: daysAgo(425), career_tier: "rookie", team_id: null, location_id: null },
      { id: A2, user_id: U2, brokerage_id: B, is_active: true, created_at: daysAgo(900), career_tier: "associate", team_id: null, location_id: null },
    ],
  }
}
/** Stages are stored UPPERCASE, as the live rows store them (the defect the old `.not("stage", "in", '("closed","cancelled")')` missed). */
function book(): Rows {
  return {
    ...people(),
    transactions: [
      { id: T(1), agent_id: A, brokerage_id: B, status: "closed", stage: "CLOSED", close_date: `${Y}-01-01`, commission_amount: 11286, purchase_price: 410000, property_address: "12 Oak St" },
      { id: T(2), agent_id: A, brokerage_id: B, status: "funded", stage: "FUNDED", close_date: `${Y}-01-01`, commission_amount: 11286, purchase_price: 410000, property_address: "40 Elm St" },
      { id: T(3), agent_id: A, brokerage_id: B, status: "under_contract", stage: "FINANCING", close_date: `${Y + 1}-01-15`, estimated_close_date: `${Y + 1}-01-15`, estimated_commission: 19470, commission_amount: null, purchase_price: 649000, health_score: 85, property_address: "7 Bay Rd" },
      { id: T(4), agent_id: A, brokerage_id: B, status: "closed", stage: "CLOSED", close_date: `${Y - 1}-06-01`, commission_amount: 9000, property_address: "3 Old Ln" },
      { id: T(5), agent_id: A2, brokerage_id: B, status: "closed", stage: "CLOSED", close_date: `${Y}-01-01`, commission_amount: 50000, property_address: "99 Not Yours Ave" },
      { id: T(6), agent_id: A, brokerage_id: B, status: "cancelled", stage: "CANCELLED", close_date: `${Y}-01-01`, commission_amount: null, property_address: "1 Gone Ct" },
    ],
    contacts: [{ id: C1, agent_id: A, brokerage_id: B, first_name: "Jamie", last_name: "Lee", created_at: daysAgo(30) }],
    messages: [{ id: "e159fb00-0000-4000-8000-000000000041", agent_id: A, contact_id: C1, direction: "inbound", replied_at: null, created_at: daysAgo(0.05) }],
  }
}
/** Install a fresh client (memSupabase + the count/head grammar + a signed-in session user) for the next drive. */
function use(seed: Rows, opts: { refuse?: Record<string, string> } = {}) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the fake is typed as a SupabaseClient; the guard extends it
  const mem: any = memSupabase(seed as never, { stampCreatedAt: true, uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]] }, ...opts })
  // `.select(cols, { count: "exact", head: true })` — memSupabase reads only the column list; the count and head options are
  // modelled HERE (data: null on head, count = the matched rows), so the tiles' count reads are real counts, not undefined.
  const from = mem.from
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the builder is the fake's own chain
  mem.from = (t: string) => {
    const b = from(t); let counting = false, head = false
    const sel = b.select, then = b.then
    b.select = (c?: string, o?: { count?: string; head?: boolean }) => { if (o?.count) counting = true; if (o?.head) head = true; sel(c); return b }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- see above
    b.then = (res: any, rej: any) => then((r: any) => res(r.error ? { ...r, count: null } : { ...r, data: head ? null : r.data, count: counting ? (Array.isArray(r.data) ? r.data.length : 0) : null }), rej)
    return b
  }
  mem.auth = { getUser: async () => (G.__FB.session?.isAuthenticated ? { data: { user: { id: G.__FB.session.userId, email: "dana@fb.test", user_metadata: {}, app_metadata: {} } }, error: null } : { data: { user: null }, error: { message: "no session" } }) }
  mem.rpc = async (name: string) => ({ data: null, error: { message: `rpc ${name} is not modelled (refused, not faked)`, code: "42883" } })
  G.__FB.svc = mem
  G.__FB.session = { ...SESSION }
  G.__FB.aiCalls = 0
  return mem
}

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__FB.React = React
  G.React ??= React
  const h = React.createElement
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a component of either tree, rendered as it stands
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  console.log(`ROOT ${ROOT}${AT_BASE ? " (BASE TREE)" : ""}`)

  // ═══ A. ONE MONEY FOLD ════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · the home's money tiles and Coaching's GCI are ONE figure; an unrecorded figure is \"—\" with its reason")
  const POL = await load("lib/finance/commission-leak-policy.ts")
  const fold = fn(POL, "foldOwnCommission")
  if (fold) {
    const mine = (book().transactions ?? []).filter((t) => t.agent_id === A)
    const f = fold(mine, `${Y}-01-01`)
    check("A1 foldOwnCommission: YTD gross $22,572 over 2 closings (closed + FUNDED; last year's deal out), pending $19,470 over the 1 deal in escrow",
      f.ytdGross === 22572 && f.ytdClosings === 2 && f.pending === 19470 && f.pendingDeals.length === 1, f)
    const unrec = fold([{ status: "closed", close_date: `${Y}-01-01`, commission_amount: null }, { status: "pending", commission_amount: null, estimated_commission: null }], `${Y}-01-01`)
    check("A1 NEGATIVE CONTROL: closings with NO commission recorded and a deal with no estimate are NO figure (null) with a reason — never $0",
      unrec.ytdGross === null && !!unrec.ytdNote && unrec.pending === null && !!unrec.pendingNote, unrec)
    const none = fold([], `${Y}-01-01`)
    check("A1 an empty book is a true $0 that says why (\"No deals closed yet this year.\" / \"No deals in escrow right now.\")",
      none.ytdGross === 0 && /No deals closed yet/.test(none.ytdNote ?? "") && none.pending === 0 && /No deals in escrow/.test(none.pendingNote ?? ""), none)
  } else check("A1 foldOwnCommission exists (the one fold both screens read)", false, absent("foldOwnCommission"))

  const AG = await load("app/actions/agents.ts")
  use(book())
  const stats = fn(AG, "getAgentStats") ? await quiet(() => AG.getAgentStats(U)) : { value: null, threw: absent("getAgentStats"), logs: [] }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the action's result, read by field
  const st: any = stats.value ?? {}
  check("A2 the home's tiles (getAgentStats for the session's user): YTD Gross $22,572 and Pending Commission $19,470 — they were hard-coded $0",
    st.ytdGCI === 22572 && st.pendingGCI === 19470, { ytdGCI: st.ytdGCI, pendingGCI: st.pendingGCI, threw: stats.threw })
  use(book(), { refuse: { transactions: "permission denied for table transactions" } })
  const refused = fn(AG, "getAgentStats") ? await quiet(() => AG.getAgentStats(U)) : { value: null, threw: "absent", logs: [] }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- see above
  const sr: any = refused.value ?? {}
  check("A3 FAIL CLOSED: a refused deals read is NO figure, says \"could not be read\" and is named in degraded — never a confident $0",
    sr.ytdGCI === null && sr.pendingGCI === null && /could not be read/.test(String(sr.ytdGCINote ?? "")) && Array.isArray(sr.degraded) && sr.degraded.includes("commission"),
    { ytdGCI: sr.ytdGCI, note: sr.ytdGCINote, degraded: sr.degraded })

  const SC = await load("lib/intelligence/agent-scorecard.ts")
  use(book())
  const cards = fn(SC, "generateAgentScorecards") ? await quiet(() => SC.generateAgentScorecards({ brokerageId: B, sinceIso: `${Y}-01-01T00:00:00.000Z` }, G.__FB.svc)) : { value: null, threw: "absent", logs: [] }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a scorecard row
  const card: any = (cards.value as any[] | null)?.find((c) => c.agentId === A) ?? null
  check("A4 Coaching's production figure (generateAgentScorecards ytdGci) EQUALS the home's YTD Gross for the same agent — $22,572 both (Coaching summed status 'closed' only, so a funded deal was missing; the home said $0)",
    card?.ytdGci === 22572 && st.ytdGCI === card?.ytdGci && card?.closings === 2, { coaching: card?.ytdGci, home: st.ytdGCI, closings: card?.closings, threw: cards.threw })

  const RADAR = await load("app/dashboard/agent/components/agent-operating-radar.tsx")
  const radarStats = { activeTransactions: 0, contactCount: 0, newContactsToday: 0, pendingTasks: 0, upcomingShowings: 0, activeListings: 0 }
  if (fn(RADAR, "AgentOperatingRadar")) {
    const vNull = visible(render(h(RADAR.AgentOperatingRadar, { loading: false, stats: { ...radarStats, pendingGCI: null, pendingGCINote: "No commission estimated on your deals in escrow yet.", ytdGCI: null, ytdGCINote: "1 closed deal has no commission recorded." } })))
    check("A5 the radar's money tiles print \"—\" and the reason for a figure nobody recorded — never \"$0\"",
      occurrences(vNull, "—") >= 2 && /no commission recorded/.test(vNull) && !/\$0\b/.test(vNull) && !/^THREW/.test(vNull), vNull.slice(0, 300))
    const vReal = visible(render(h(RADAR.AgentOperatingRadar, { loading: false, stats: { ...radarStats, activeTransactions: 1, pendingGCI: 19470, ytdGCI: 22572 } })))
    check("A5 the radar prints the exact figure Coaching prints ($22,572), not a rounded \"$23K\"", vReal.includes("$22,572") && vReal.includes("$19,470"), vReal.slice(0, 300))
  } else check("A5 the operating radar renders", false, RADAR.__err)

  const FIN = await load("app/dashboard/agent/components/agent-financial-intelligence.tsx")
  if (fn(FIN, "AgentFinancialIntelligence")) {
    // The same empty-tenant data in both prop shapes (the base card took `commissions` / `activeTransactionCount`).
    const empty = { commissions: [], monthlyExpenses: [], awaitingPayout: [], pendingDeals: [], activeTransactionCount: 0, loading: false,
      pendingGCI: 0, pendingNote: "No deals in escrow right now.", ytdGCI: 0, ytdNote: "No deals closed yet this year." }
    const vEmpty = visible(render(h(FIN.AgentFinancialIntelligence, empty)))
    check("A6 with no deals the financial card draws no \"Pipeline health\" bar (it read \"Pipeline health 0%\" on an empty account)",
      !/Pipeline health/i.test(vEmpty) && !/^THREW/.test(vEmpty), vEmpty.slice(0, 300))
    const vPend = visible(render(h(FIN.AgentFinancialIntelligence, { ...empty, pendingGCI: 19470, pendingNote: null, ytdGCI: null, ytdNote: "1 closed deal has no commission recorded.",
      pendingDeals: [{ id: T(3), address: "7 Bay Rd", closeDate: `${Y + 1}-01-15`, figure: { amount: 19470, basis: "estimated" } }] })))
    // PIN MOVED (wave 159 round QZ pass 9, lane XA — the review: the deal's commission was printed six times on agent home): this
    // card no longer repeats the radar's "Pending Commission" / "YTD Gross" tiles. Same rule — the deal in escrow is listed with its
    // figure, and an unrecorded YTD reads "—" with the reason — now said ONCE, by the survivor: the radar (A5 above renders it).
    check("A6 with a deal in escrow the card lists it with its figure, and an unrecorded YTD reads \"—\" with the reason (said once, by the radar — A5)",
      vPend.includes("7 Bay Rd") && vPend.includes("$19,470") && !/YTD Gross Income|Pending Commission/.test(vPend), vPend.slice(0, 400))
  } else check("A6 the financial card renders", false, FIN.__err)

  // ═══ B. ONE ACTIVE-DEAL DEFINITION ════════════════════════════════════════════════════════════════════════════════════
  section("B · \"active deals\" means IN ESCROW everywhere: the tile, Deal Intelligence, the pipeline summary and the daily brief")
  const BR = await load("app/actions/briefing-actions.ts")
  use(book())
  const own = (book().transactions ?? []).filter((t) => t.agent_id === A)
  check("B0 POSITIVE CONTROL: the fixture is not vacuous — Dana has 5 deals, only 1 of them in escrow (closed, funded, last year's, cancelled)", own.length === 5 && own.filter((t) => t.status === "under_contract").length === 1)
  const act = fn(BR, "getActiveTransactions") ? await quiet(() => BR.getActiveTransactions()) : { value: null, threw: "absent", logs: [] }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the action's rows
  const actIds = ((act.value as any)?.transactions ?? []).map((t: any) => t.id)
  check("B1 Deal Intelligence (getActiveTransactions) lists the 1 deal in escrow — no CLOSED / FUNDED / CANCELLED deal (the stage filter let every one through)",
    actIds.length === 1 && actIds[0] === T(3), { ids: actIds, threw: act.threw })
  const pipe = fn(BR, "getPipelineSummary") ? await quiet(() => BR.getPipelineSummary()) : { value: null, threw: "absent", logs: [] }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- see above
  const pc = (pipe.value as any)?.activeCount
  check("B2 the pipeline summary counts the same 1 deal the home's Active Deals tile counts", pc === 1 && st.activeTransactions === 1, { pipeline: pc, tile: st.activeTransactions })
  const DBG = code("lib/intelligence/daily-briefing-generator.ts")
  const OLD_ACTIVE = /\.not\(\s*"stage"\s*,\s*"in"\s*,\s*'\("closed","cancelled"\)'\s*\)/
  const NEW_ACTIVE = /\.from\("transactions"\)\s*\.select\([^)]*\)\s*\.eq\("agent_id",\s*\w+\)\s*\.in\("status",\s*\[\.\.\.TRANSACTION_STATUSES_IN_ESCROW\]\)/
  check("B3 the daily brief's active deals read the in-escrow statuses, and no stage filter remains in the generator", NEW_ACTIVE.test(DBG) && !OLD_ACTIVE.test(DBG))
  check("B3 POSITIVE CONTROL: the finder recognises the old stage filter in a specimen", OLD_ACTIVE.test(`.eq("agent_id", agentsId)\n      .not("stage", "in", '("closed","cancelled")')`))
  const BRA = code("app/actions/briefing-actions.ts")
  check("B3 briefing-actions keeps no stage-based active filter (getActiveTransactions + both getPipelineSummary reads)", !OLD_ACTIVE.test(BRA) && occurrences(BRA, '.in("status", [...TRANSACTION_STATUSES_IN_ESCROW])') >= 3)

  // ═══ C. ONE APPROVALS READ ════════════════════════════════════════════════════════════════════════════════════════════
  section("C · the brief's \"needs your judgment\" and the approvals banner read ONE helper (pendingApprovalsForViewer)")
  const UTB = await load("lib/intelligence/user-type-briefs/index.ts")
  G.__FB.briefing = { user_id: U, agent_id: A, brokerage_id: B, briefing_date: NOW.toISOString().slice(0, 10), summary: "Your day.", generated_at: NOW.toISOString(),
    top_priority_actions: [{ priority: "high", action: "Confirm appraisal appointment", context: "7 Bay Rd" }], hot_leads: [], deals_at_risk: [], tasks_overdue: 0 }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a brief, read by field
  const brief = async (approvals: unknown): Promise<any> => { use(book()); G.__FB.approvals = approvals; G.__FB.approvalSeats = []; return (await quiet(() => UTB.generateUserTypeBrief({ userType: "agent", userId: U, brokerageId: B }))).value }
  if (fn(UTB, "generateUserTypeBrief")) {
    const two = await brief({ ok: true, items: [{ id: "a1" }, { id: "a2" }] })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a brief priority
    const ap = (two?.priorities ?? []).find((p: any) => /^pending-approvals/.test(String(p.id)))
    check("C1 two approvals waiting → the agent's brief says \"2 items waiting for your approval\" under needs-your-judgment, read for the SESSION seat (it said \"Nothing is waiting\" under a banner reading 2)",
      ap?.title === "2 items waiting for your approval" && ap?.lens === "needs_judgment" && G.__FB.approvalSeats.some((s: { userId?: string; brokerageId?: string }) => s.userId === U && s.brokerageId === B),
      { ap, seats: G.__FB.approvalSeats })
    check("C1 the day's top action stays first; the approvals item is appended", two?.priorities?.[0]?.title === "Confirm appraisal appointment", two?.priorities?.map((p: { title: string }) => p.title))
    const zero = await brief({ ok: true, items: [] })
    check("C2 none waiting → no approvals item (the card's \"Nothing is waiting\" is then true)", !(zero?.priorities ?? []).some((p: { id: string }) => /^pending-approvals/.test(String(p.id))))
    const down = await brief({ ok: false, error: "Your approval queue could not be read — try again in a moment." })
    check("C3 FAIL CLOSED: a queue that could not be read says so — never \"nothing waiting\"",
      (down?.priorities ?? []).some((p: { id: string; title: string }) => p.id === "pending-approvals-unread" && /could not be checked/.test(p.title)))
  } else check("C1 the user-type brief loads", false, UTB.__err)
  const callsHelper = (src: string) => /\bpendingApprovalsForViewer\s*\(/.test(src)
  check("C4 the banner's route and the brief both call pendingApprovalsForViewer, and the route no longer aggregates on its own",
    callsHelper(tokens("app/api/approvals/pending/route.ts")) && callsHelper(tokens("lib/intelligence/user-type-briefs/index.ts")) && !/\baggregatePendingApprovals\s*\(/.test(tokens("app/api/approvals/pending/route.ts")))
  check("C4 POSITIVE CONTROL: the finder sees a call in a specimen and not in a comment", callsHelper("const p = await pendingApprovalsForViewer({ userId })") && !callsHelper(blankStrings(stripComments("// pendingApprovalsForViewer(x)\nconst y = 1"))))
  const BANNER = code("app/components/ApprovalsBanner.tsx")
  check("C5 the banner prints the brief's own sentence (\"N item(s) waiting for your approval\") and draws nothing at zero",
    /\{count\} \{count === 1 \? "item" : "items"\} waiting for your approval/.test(BANNER) && /if \(!count\) return null/.test(BANNER))

  // ═══ D. ONE LICENSE STATE ═════════════════════════════════════════════════════════════════════════════════════════════
  section("D · the license widget shows ONE state: on file (an agent_licenses number) or \"Not on file\" with its fix link")
  const LIC = await load("app/dashboard/agent/components/license-compliance-widget.tsx")
  const rows = fn(LIC, "licenseRows")
  if (rows) {
    const none = rows([])
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a compliance row
    const lic = none.filter((r: any) => /license/i.test(r.label))
    check("D1 no license on file → ONE row: \"Not on file\", no reference number beside it, and a link to add it",
      lic.length === 1 && lic[0].missingLabel === "Not on file" && !lic[0].reference && lic[0].fixHref === "/dashboard/onboarding/license", none)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- see above
    const blank = rows([{ license_type: "Salesperson", license_state: "FL", license_number: null, expiration_date: null }]).filter((r: any) => /license/i.test(r.label))
    check("D1 a license row with no number is still \"Not on file\" (the setup detector's rule), not a second state", blank.length === 1 && blank[0].missingLabel === "Not on file", blank)
    const onFile = rows([{ license_type: "Salesperson", license_state: "FL", license_number: "SL3418720", expiration_date: `${Y + 2}-03-31` }])
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- see above
    check("D1 a license on file shows its number and expiry, and no \"Not on file\" license row", onFile.some((r: any) => r.reference === "SL3418720") && !onFile.some((r: any) => /license/i.test(r.label) && r.missingLabel === "Not on file"), onFile)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- see above
    check("D1 ethics training reads \"Not tracked here yet\" (no schema) — never a confirmed gap", none.some((r: any) => /Ethics/.test(r.label) && r.missingLabel === "Not tracked here yet"))
  } else check("D1 licenseRows exists (the one rule the widget renders)", false, absent("licenseRows"))
  const AGENTS_READ = /\.from\(\s*"agents"\s*\)/
  check("D2 the widget no longer falls back to agents.license_number (the \"License #SL-000004\" beside \"Not on file\")", !AGENTS_READ.test(code("app/dashboard/agent/components/license-compliance-widget.tsx")))
  check("D2 POSITIVE CONTROL: the finder sees the fallback read in a specimen", AGENTS_READ.test(`await supabase.from("agents").select("license_number")`))
  check("D2 the fix link's route exists", existsSync(join(ROOT, "app/dashboard/onboarding/license/page.tsx")))

  // ═══ E. ONE SETUP METER ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("E · one setup meter at a time on the agent home")
  const PAGE = code("app/dashboard/agent/page.tsx")
  const meters = (src: string) => occurrences(blankStrings(src), "<CriticalSetupMeterClient")
  check("E1 the critical meter is mounted ONLY as the setup card's successor (whenRequiredDone) — never stacked above it",
    // PIN MOVED (wave 159 round QZ pass 7, lane UA): the card also takes a `footer` now (the agent's connections line), so the tag
    // no longer closes right after `whenRequiredDone` — the rule is the same: the meter is passed as whenRequiredDone, once.
    /<SetupReadinessCardClient\s+whenRequiredDone=\{<CriticalSetupMeterClient variant="compact" \/>\}(?:\s+footer=\{[^\n]*\})?\s*\/>/.test(PAGE) && meters(PAGE) === 1)
  check("E1 POSITIVE CONTROL: the counter sees the stacked shape (two meters) in a specimen",
    meters(`<CriticalSetupMeterClient variant="compact" />\n<SetupReadinessCardClient whenRequiredDone={<CriticalSetupMeterClient variant="compact" />} />`) === 2)
  const CARD = code("app/components/onboarding/setup-readiness-card-client.tsx")
  check("E2 once required steps are done the card hands over to the successor ALONE (no second percentage beside it)",
    /if \(readiness\.isComplete && whenRequiredDone\) return <>\{whenRequiredDone\}<\/>/.test(CARD))

  // ═══ F. CAREER TIER ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("F · the career tier shown is the one earned; progress toward the next tier is real")
  const CT = await load("app/actions/career-tier.ts")
  use(book())
  const prog = fn(CT, "getAgentCareerProgress") ? await quiet(() => CT.getAgentCareerProgress(A)) : { value: null, threw: "absent", logs: [] }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the action's result
  const cp: any = prog.value
  check("F1 stored \"rookie\" but 14 months with the brokerage (Associate is earned) → shown Associate, marked earned-not-recorded, measured toward Senior below 100% (it read \"Rookie · Next: Associate 100%\")",
    cp?.current === "associate" && cp?.earnedNotRecorded === true && cp?.progress?.nextTier === "senior" && cp?.progress?.pctToNext < 100,
    { current: cp?.current, earnedNotRecorded: cp?.earnedNotRecorded, next: cp?.progress?.nextTier, pct: cp?.progress?.pctToNext, threw: prog.threw, logs: prog.logs.slice(0, 3) })
  const TIER = await load("lib/recruiting/career-tier.ts")
  const shown = fn(TIER, "displayedCareerTier")
  if (shown) {
    const rookieStats = { closingsLifetime: 0, closingsTrailing24m: 0, closingsTrailing36m: 0, monthsActive: 1, teamSize: 0 }
    const s = shown("senior", rookieStats)
    check("F2 POSITIVE CONTROL: a tier never goes DOWN on display (stored senior, rookie stats → senior, nothing pending)", s.tier === "senior" && s.earnedNotRecorded === false, s)
    check("F2 an unknown stored value reads as rookie", shown("superstar", rookieStats).tier === "rookie")
  } else check("F2 displayedCareerTier exists", false, absent("displayedCareerTier"))
  const TCARD = code("app/components/agent/career-tier-card.tsx")
  check("F3 the card says \"Ready for broker approval\" instead of a bare 100% for an approval tier, and why the record lags (\"next weekly tier review\")",
    /Ready for broker approval/.test(TCARD) && /next weekly tier review/.test(TCARD) && /data\.earnedNotRecorded/.test(TCARD))

  // ═══ G. COACHING ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("G · Coaching: no activity is no score; a score says what it measures; the gap is stated once")
  const AC = await load("lib/kernel/agent-coaching.ts")
  const CC = await load("app/dashboard/coaching/coaching-dashboard-client.tsx")
  const weekly = async (seed: Rows, competency: unknown) => { use(seed); G.__FB.competency = competency; return (await quiet(() => AC.getAgentWeeklyReport(A, { now: NOW }, G.__FB.svc))) }
  const coachingProps = (weeklyReport: unknown) => ({ agentId: A, brokerageId: B, userId: U, weeklyReport, buyerCoaching: [], sellerCoaching: [], interventions: [], moments: [], teamMoments: null,
    suggestions: [{ id: "s1", title: "Call Jamie back about rates", description: "They asked twice this week.", priority: 2, status: "pending" }],
    callCoachingTips: [{ category: "objection_handling", priority: "high", tip: "Name the objection back before you answer it.", improvement_area: "Objections" }] })
  const DIAL = /text-3xl font-bold text-foreground">\d+</
  if (fn(AC, "getAgentWeeklyReport")) {
    const emptyRun = await weekly(people(), { gaps: [] })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the weekly report
    const er: any = emptyRun.value
    check("G1 a new agent with no activity gets NO score (null) — it awarded a \"70 Score\"", !!er && er.overall_score === null && /getting started/i.test(String(er.headline)), { score: er?.overall_score, headline: er?.headline, threw: emptyRun.threw })
    if (fn(CC, "CoachingDashboardClient")) {
      const html = render(h(CC.CoachingDashboardClient, coachingProps(er)))
      const v = visible(html)
      check("G2 the empty Weekly Report draws no score dial and no \"Areas to Improve\" heading over nothing", !DIAL.test(html) && !/out of 100/.test(v) && !/Areas to Improve/i.test(v) && !/^THREW/.test(html), v.slice(0, 300))
      check("G2 the empty buyers tab offers the first step: \"Add a buyer\" → /crm/contacts/new", /href="\/crm\/contacts\/new"[^>]*>(?:<[^>]+>)*\s*Add a buyer/.test(html) || (/Add a buyer/.test(v) && html.includes('href="/crm/contacts/new"')), v.slice(0, 200))
      check("G2 a suggestion's button says what it does (\"Mark done\" — it marks the suggestion actioned), not \"Execute\"", /Mark done/.test(v) && !/\bExecute\b/.test(v))
      check("G2 the add-a-contact route exists", existsSync(join(ROOT, "app/crm/contacts/new/page.tsx")))
    } else check("G2 the coaching client renders", false, CC.__err)

    const fullRun = await weekly(book(), { gaps: [{ skill: "buyer_consultation", label: "Buyer consultation", score: 40, evidence: ["2 of 6 buyer meetings ended with a signed agreement"] }] })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- see above
    const fr: any = fullRun.value
    // PIN MOVED (wave 159 round QZ, lane FQ6): the sentence now says the closings are this year's ("booked this year") — the
    // Weekly Report drew it under "This Week's Wins". Same assertion: the home's figure over 2 closings.
    check("G3 Coaching's win line carries the home's figure: \"$22,572 GCI year-to-date\" over 2 closings", (fr?.wins ?? []).some((w: string) => /2 closings booked this year \(\$22,572 GCI year-to-date\)/.test(w)), fr?.wins ?? fullRun.threw)
    check("G3 one deal in escrow reads \"Your 1 active deal is healthy\" (it said \"1 active deal are healthy\")",
      (fr?.wins ?? []).some((w: string) => /Your 1 active deal is healthy/.test(w)) && !(fr?.wins ?? []).some((w: string) => /active deals? are healthy/.test(w) && /Your 1 /.test(w)), fr?.wins ?? null)
    const said = [fr?.top_recommendation, fr?.why_this_focus, ...(fr?.gaps ?? []), ...(fr?.focus_evidence ?? []), ...(fr?.deal_focus !== fr?.top_recommendation ? [fr?.deal_focus] : [])].filter(Boolean).join(" ¶ ")
    check("G3 the focused gap (buyer consultation 40/100) is stated ONCE across what the report draws — it was the focus, an \"area to improve\" and the evidence line",
      occurrences(said, "40/100") === 1, said.slice(0, 600))
    check("G3 a score comes with what it measures (score_basis), and the page draws it under the dial",
      typeof fr?.overall_score === "number" && /Weekly coaching score/.test(String(fr?.score_basis ?? "")), { score: fr?.overall_score, basis: fr?.score_basis })
    if (fn(CC, "CoachingDashboardClient") && fr) {
      const html = render(h(CC.CoachingDashboardClient, coachingProps(fr)))
      check("G3 a real score draws the dial, labelled for assistive tech (\"Weekly coaching score: N out of 100\") with its basis",
        DIAL.test(html) && new RegExp(`aria-label="Weekly coaching score: ${fr.overall_score} out of 100"`).test(html) && visible(html).includes(String(fr.score_basis ?? "∅")))
    }
  } else check("G1 getAgentWeeklyReport loads", false, AC.__err)
  const COACH_ACT = code("app/actions/coaching.ts")
  const SEVENTY = /overall_score:\s*70\b/
  check("G4 the coaching action's empty fallback awards no score (overall_score: null)", !SEVENTY.test(COACH_ACT) && /overall_score:\s*null/.test(COACH_ACT))
  check("G4 POSITIVE CONTROL: the finder sees the old 70 in a specimen", SEVENTY.test("report ?? { overall_score: 70, headline: \"Getting started\" }"))
  const coachingScore = fn(AC, "coachingScore")
  if (coachingScore) check("G5 coachingScore: not-enough-data → null; a strength and one leak → 80 (the documented rule, unchanged)",
    coachingScore({ notEnoughData: true, strengths: [], leaks: [] }) === null && coachingScore({ notEnoughData: false, strengths: ["x"], leaks: ["y"] }) === 80)

  // ═══ H. AI UNAVAILABLE IS A TYPED RESULT ══════════════════════════════════════════════════════════════════════════════
  section("H · with no AI key the gameplan and the weekly plan RESOLVE with the reason; the receipt still settles failed")
  const CP = await load("app/actions/copilot.ts")
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- ledger rows
  const ledgerRows = (action: string): any[] => (G.__FB.svc?.tables?.agent_action_ledger ?? []).filter((r: any) => r.action === action)
  if (fn(CP, "generateDailyGameplan")) {
    use(book()); G.__FB.aiOk = false
    const run = await quiet(() => CP.generateDailyGameplan(U))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the action's result
    const gp: any = run.value
    check("H1 no AI key → generateDailyGameplan RESOLVES (it threw → \"500 POST /dashboard/agent\"): ai_unavailable, no summary, the reason in words, and the lists still there",
      !run.threw && gp?.ai_unavailable === true && gp?.ai_summary === null && /not configured/.test(String(gp?.ai_unavailable_reason ?? "")) && Array.isArray(gp?.people_to_call) && G.__FB.aiCalls === 1,
      run.threw ?? { ai_unavailable: gp?.ai_unavailable, reason: gp?.ai_unavailable_reason, aiCalls: G.__FB.aiCalls })
    const led = ledgerRows("ai.daily_gameplan.generate")
    check(`H1 the receipt (ai.daily_gameplan.generate) still settles FAILED (outcome: ${led[0]?.outcome}) — the evidence that the AI did not run is unchanged`, led.length === 1 && led[0].status === "failed", led.map((r) => ({ status: r.status, outcome: r.outcome })))
    use(book()); G.__FB.aiOk = true
    const ok = await quiet(() => CP.generateDailyGameplan(U))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- see above
    const okv: any = ok.value
    check("H1 POSITIVE CONTROL: the success path is unchanged — a summary, no ai_unavailable flag, the receipt EXECUTED",
      !ok.threw && typeof okv?.ai_summary === "string" && okv?.ai_unavailable === undefined && ledgerRows("ai.daily_gameplan.generate")[0]?.status === "executed", ok.threw ?? okv?.ai_summary)
    G.__FB.aiOk = false
  } else check("H1 generateDailyGameplan loads", false, CP.__err)
  const CAL = await load("app/actions/ai-calendar-management.ts")
  if (fn(CAL, "generateWeeklyPlan")) {
    use(book()); G.__FB.aiOk = false
    const run = await quiet(() => CAL.generateWeeklyPlan({ agentId: A, weekStartDate: NOW.toISOString().slice(0, 10), forceRegenerate: true }))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- see above
    const wp: any = run.value
    check("H2 no AI key → generateWeeklyPlan returns { success: false, aiUnavailable: true } with the reason in words (it returned a bare refusal)",
      !run.threw && wp?.success === false && wp?.aiUnavailable === true && /not configured/.test(String(wp?.error ?? "")), run.threw ?? wp)
    const led = ledgerRows("calendar.weekly_plan.generate")
    check(`H2 its receipt (calendar.weekly_plan.generate) settles FAILED (outcome: ${led[0]?.outcome})`, led.length === 1 && led[0].status === "failed", led.map((r) => ({ status: r.status, outcome: r.outcome })))
    use(book()); G.__FB.aiOk = true
    const ok = await quiet(() => CAL.generateWeeklyPlan({ agentId: A, weekStartDate: NOW.toISOString().slice(0, 10), forceRegenerate: true }))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- see above
    const okv: any = ok.value
    check("H2 POSITIVE CONTROL: the success path is unchanged — the plan comes back and the receipt is EXECUTED",
      okv?.success === true && !!okv?.weeklyPlan?.weekOverview && ledgerRows("calendar.weekly_plan.generate")[0]?.status === "executed", ok.threw ?? okv)
    G.__FB.aiOk = false
  } else check("H2 generateWeeklyPlan loads", false, CAL.__err)
  check("H3 the clients render the reason: the gameplan card reads gameplan.ai_unavailable, the weekly-plan widget reads aiUnavailable",
    /gameplan\.ai_unavailable\b/.test(tokens("app/dashboard/agent/page.tsx")) && /\.aiUnavailable\b/.test(tokens("app/dashboard/agent/components/weekly-plan-widget.tsx")))

  // ═══ I. SUBSTANCE ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("I · each thing said once; an empty book says what is true and offers the first step")
  const NBA = await load("app/dashboard/agent/components/agent-next-best-actions.tsx")
  const TASK = "Confirm appraisal appointment"
  const nba = (p: Record<string, unknown>) => visible(render(h(NBA.AgentNextBestActions, { briefingActions: [], dealsAtRisk: [], upcomingShowings: [], actionPlans: [], ...p })))
  if (fn(NBA, "AgentNextBestActions")) {
    const twice = nba({ briefingActions: [{ priority: "high", action: TASK, context: "7 Bay Rd", entity_id: T(3) }, { priority: "high", action: `${TASK}.`, context: "7 Bay Rd", entity_id: T(3) }] })
    check("I1 the same task on the same deal is listed ONCE in Next Best Actions", occurrences(twice, TASK) === 1, twice.slice(0, 300))
    const two = nba({ briefingActions: [{ priority: "high", action: TASK, entity_id: T(3) }, { priority: "high", action: TASK, entity_id: T(1) }] })
    check("I1 POSITIVE CONTROL: the same task on two DIFFERENT deals stays twice", occurrences(two, TASK) === 2, two.slice(0, 300))
    const stated = nba({ briefingActions: [{ priority: "high", action: TASK, entity_id: T(3) }], actionPlans: [{ id: "p1", title: TASK, contact_id: null }], excludeTitles: [TASK] })
    // PIN MOVED (wave 159 round QZ pass 6, lane TA): with everything it held already stated in Today's focus the card is not
    // drawn at all (owner: "if there is nothing new, then dont show those sections"), so it no longer points up. Same rule: what
    // Today's focus states is never said here again.
    check("I1 what Today's focus already states is left out here — and with nothing left the card is not drawn", occurrences(stated, TASK) === 0 && stated === "", stated.slice(0, 300))
    const newBook = nba({ bookSize: { contacts: 0, activeDeals: 0 } })
    check("I2 an account with no contacts: \"No contacts yet.\" and \"Add your first contact\" — never \"Great work today\"",
      /No contacts yet\./.test(newBook) && /Add your first contact/.test(newBook) && !/Great work/i.test(newBook), newBook)
    const clear = nba({ bookSize: { contacts: 4, activeDeals: 1 } })
    check("I2 a real book with nothing waiting draws no card (not \"No contacts yet\", not a celebration)",
      // Sentence updated by wave 159 round QZ fix lane FQ1 (same assertion): the card reads only today's brief, so it says nothing
      // from the BRIEF is waiting — it said "Nothing is waiting on you" above a full Action Queue.
      // PIN MOVED (wave 159 round QZ pass 6, lane TA): an empty "Next Best Actions" card under Today's focus and the Action Queue
      // said there was nothing more — it is no longer drawn. The rule (never a celebration, never "No contacts yet" for a real
      // book) holds on what is left: nothing.
      clear === "" && !/No contacts yet/.test(clear) && !/Great work/i.test(clear), clear)
  } else check("I1 Next Best Actions renders", false, NBA.__err)
  const nbaTag = /<AgentNextBestActions[\s\S]*?\/>/.exec(PAGE)?.[0] ?? ""
  check("I3 the page hands Next Best Actions the brief's titles (excludeTitles) and the book size (bookSize)", /excludeTitles=/.test(nbaTag) && /bookSize=/.test(nbaTag), nbaTag.slice(0, 200))
  const STRIP = await load("app/dashboard/agent/components/agent-command-strip.tsx")
  if (fn(STRIP, "AgentCommandStrip")) {
    const vNone = visible(render((h as any)(STRIP.AgentCommandStrip, { agentName: "Dana", briefing: null, actionPlans: [], onRefreshBriefing() {}, refreshing: false })))
    const vSome = visible(render((h as any)(STRIP.AgentCommandStrip, { agentName: "Dana", actionPlans: [], onRefreshBriefing() {}, refreshing: false,
      briefing: { summary: "x", market_pulse: "Inventory is up 4% this month.", top_priority_actions: [{ priority: "high", action: TASK }], deals_at_risk: [], hot_leads: [{ name: "Jamie" }], tasks_overdue: 1 } })))
    check("I4 the command strip prints no second greeting (the page's heading already says \"Welcome back\")", !/Good (morning|afternoon|evening)/.test(vNone + vSome), (vNone + " | " + vSome).slice(0, 300))
    check("I4 it no longer repeats Today's focus (the top action, \"All active deals are healthy\", the counts)",
      !vSome.includes(TASK) && !/All active deals are healthy/.test(vSome) && !/overdue action/.test(vSome) && /Generate today's briefing/.test(vNone), vSome.slice(0, 300))
  } else check("I4 the command strip renders", false, STRIP.__err)
  const stripTag = /<AgentCommandStrip[\s\S]*?\/>/.exec(PAGE)?.[0] ?? ""
  check("I4 the page passes the strip no name and no action plans", !!stripTag && !/agentName=|actionPlans=/.test(stripTag), stripTag.slice(0, 200))
  const INC = code("app/dashboard/agent/components/income-forecast-card.tsx")
  check("I5 the income forecast says \"After tonight's update\", not \"Once the cron runs\"", /After tonight(&apos;|')s update/.test(INC) && !/cron runs/i.test(INC)) // INC is code(): stripComments already ran (scripts/strip-comments.ts) — no second, hand-rolled pass
  if (fn(CP, "suggestNextActions")) {
    use(book())
    const sug = await quiet(() => CP.suggestNextActions(U))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a suggestion
    const said1 = ((sug.value as any)?.suggestions ?? []).map((s: any) => s.action)
    check("I6 one unanswered message reads \"Reply to 1 unanswered message\" (it said \"1 unanswered messages\")", said1.includes("Reply to 1 unanswered message"), said1)
  } else check("I6 suggestNextActions loads", false, CP.__err)
  const nbaAt = PAGE.indexOf("<AgentNextBestActions"), npsAt = PAGE.indexOf("<NpsSurveyCard")
  check("I7 the NPS survey sits at the end of the page, after the work (it sat above Next Best Actions)", nbaAt > 0 && npsAt > nbaAt && PAGE.indexOf("<NpsSurveyCard", npsAt + 1) < 0, { nbaAt, npsAt })
  const TWP = code("app/dashboard/calendar/components/os/this-week-preview.tsx")
  check("I8 the week preview says a failed plan changed nothing", /Nothing was changed\./.test(TWP))

  // ═══ J. RESPONSIVE (tokens) ═══════════════════════════════════════════════════════════════════════════════════════════
  section("J · the 360–1440 px fixes, as the class tokens they rest on")
  const DEAL = code("app/dashboard/agent/components/agent-deal-intelligence.tsx")
  check("J1 Deal Intelligence rows stack below sm (flex-col … sm:flex-row) and the address truncates inside min-w-0", /flex flex-col gap-2 py-3 sm:flex-row/.test(DEAL) && /min-w-0 max-w-full truncate/.test(DEAL))
  const SUPER = code("app/dashboard/agent/components/agent-superpowers-panel.tsx")
  check("J2 the Superpowers campaign buttons wrap and go full width on a phone; no Button nested inside a Link", /<Button asChild variant="outline" size="sm" className="w-full sm:w-auto">/.test(SUPER) && !/<Link[^>]*>\s*<Button/.test(SUPER))
  check("J3 the income forecast header wraps (flex-wrap) and its three columns stack below 400 px", /flex flex-wrap items-center justify-between gap-2/.test(INC) && /grid-cols-1[^"]*min-\[400px\]:grid-cols-3/.test(INC))
  // PIN MOVED (wave 159 round QZ pass 6, lane TA): the two fixed columns became ONE balanced two-column flow (the right column
  // ended far above the left one at 1280/1440). Same rule: every card in it can shrink (min-w-0), so none is squeezed.
  check("J4 the agent page's cards can shrink (min-w-0) so none is squeezed", /data-agent-home-flow/.test(PAGE) && /lg:columns-2[^"]*\[&>\*\]:min-w-0/.test(PAGE))
  const COACH = code("app/dashboard/coaching/coaching-dashboard-client.tsx")
  // PIN MOVED (wave 159 round QZ, lane FQ6): the lg-only 600/300 px boxes clipped the third suggestion, a "Mark done" and the second
  // buyer playbook at 1280/1440 (reviewer S1), so they are gone at every width. The rule is the same and now holds everywhere: no
  // fixed-height inner scroll box — the second conjunct (an lg box must exist) was a waypoint of the earlier fix.
  check("J5 Coaching: no fixed-height inner scroll box at any width (no max-h-[…px] box, lg: or not)", COACH.length > 0 && !/max-h-\[\d+px\]/.test(COACH))
  check("J5 POSITIVE CONTROL: the finder sees a scroll box in a specimen, prefixed or not", /max-h-\[\d+px\]/.test(`<TabsContent value="buyers" className="max-h-[600px] overflow-y-auto">`) && /max-h-\[\d+px\]/.test(`<CardContent className="space-y-3 lg:max-h-[300px] lg:overflow-y-auto">`))
  check("J6 Coaching: the Call Behavior badge wraps inside its card at 1280 (whitespace-normal, max-w-full)", /max-w-full whitespace-normal/.test(COACH))
  check("J7 the approvals banner stacks on a phone (flex-col … sm:flex-row) with a full-width button", /flex flex-col gap-3[^"]*sm:flex-row/.test(BANNER) && /w-full shrink-0[^"]*sm:w-auto/.test(BANNER))

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_FB_PASS" : "WAVE159_FB_FAIL")
  console.log(`BLIND SPOTS:
  · The database is scripts/in-memory-supabase.ts (RLS is not modelled — the tenant and agent predicates the code writes are what
    scope the reads); count/head selects are modelled in this guard over its rows. Stages are seeded UPPERCASE as stored live.
  · The session (getAgentContext), the approval queue (pendingApprovalsForViewer), the daily briefing body, the competency model
    and the AI provider are stubbed. The gates around them (requireCaller, authorizeForUser, authorizeForAgent) and the action
    ledger run for real against the in-memory rows.
  · No page was rendered by a running Next server and nothing here measures pixels: J reads class tokens. Whether 360 / 390 /
    1280 / 1440 px look right is the lane's Chromium captures; the page itself (app/dashboard/agent/page.tsx) is read as source.
  · Components that fetch on mount (the setup card, the approvals banner, the career tier card) render nothing under
    react-dom/server; their decisions are read as source (E2, C5, F3) and their data paths are driven (C1–C3, F1).`)
  process.exit(failed === 0 ? 0 : 1)
}

void main().catch((e) => { console.log(`CRASH ${String((e as Error)?.stack ?? e).slice(0, 800)}`); console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE159_FB_FAIL"); process.exit(1) })
