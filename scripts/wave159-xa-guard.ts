#!/usr/bin/env tsx
/**
 * scripts/wave159-xa-guard.ts — wave 159 round QZ (screen pass 9), fix lane XA: the agent home and the coaching screen, judged
 * on the defects the independent review named (scores-p9: agent-home 19/25 with task clarity 3; coaching 21/25 with task clarity
 * and correctness 4).
 *
 *   A  agent home, ONE place per fact: the Action Queue folds the items on the next best action's deal (the brief now carries
 *      that deal); Business Intelligence prints neither the radar's two commission figures nor "Net Pipeline Value" without an
 *      expense, and the soonest closing is its own escrow row; the time-saved card points at the approvals count instead of
 *      repeating it; "View full briefing" is Today's focus' last line, with ONE refresh
 *   B  agent home, identity / substance / responsive / correctness: "Smarter This Week" is one compact row; the Superpowers odd
 *      tile takes its row; the podcast tile says what it does; the heart is inside its sentence; the gameplan has as many
 *      columns as lists; the at-risk share names where it comes from; the empty CRM's journey step says to add a contact
 *   C  coaching: a high or critical deal finding leads the report column; the focus is titled "Coaching focus this week" and
 *      says no "Do this first:"; the finding's open task carries its tense worked out today (the fixture stores no due date);
 *      a strength wears no priority chip; the disabled goal tab reads; the helper lines are 14 px
 *   G  this guard runs in the chain, once, after test:wave159-vf
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-xa-guard.ts
 * Red at base:  W159XA_ROOT=<an export of eaed13409> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-xa-guard.ts
 * Result:       WAVE159_XA_OK | WAVE159_XA_FAIL — N passed, M failed.
 *
 * The harness is scripts/wave159-vf-guard.ts's (itself lane UA's / FQ13's): client components render through react-dom/server
 * over the in-memory database (scripts/in-memory-supabase.ts), every server action stubbed, the model, sends and the kernel
 * emitter blocked. Source scans read stripped source (scripts/strip-comments.ts) — a tombstone is not a call site.
 *
 * BLIND SPOTS (published beside the numbers): nothing here runs a browser — widths, wrapping and the fold are judged on class
 * tokens and DOM order, never on measured pixels; react-dom/server runs no effects, so self-loading cards (the Action Queue, the
 * lifetime panel, the Smarter widget, the time-saved card) are judged through their pure rules and stripped source; the agent
 * page is too large for this harness and is read from stripped source; the coaching page's task read is read from source (its
 * words come from the rule checked by name); the composer's at-risk note is checked by source here and behaviourally by
 * test:wave159-c (its pins moved with this lane); the header "Your own work" chip at 1280 is shell (CROSS-LANE, 159XA.md).
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

process.env.TZ = "America/New_York"

const ROOT = process.env.W159XA_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)

// ── seams (before any product module loads) ─────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__XA = { mem: null as MemClient | null, seat: null as string | null, React: null as any, calls: { model: 0, sends: 0, emit: 0, lifecycle: 0, callbacks: 0 } }
const F = G.__XA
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
const S = "globalThis.__XA"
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
  // The agent brief wraps the day's briefing (generateDailyBriefing); the guard hands it the briefing row it would read, so the
  // brief's own work — the deal behind each priority — is what is judged. taskDueWords and the rest stay real.
  "lib/intelligence/daily-briefing-generator.ts": `export async function generateDailyBriefing(){ return ${S}.briefing }`,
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
const openTag = (html: string, marker: RegExp): string => { const m = marker.exec(html); if (!m) return ""; const at = html.lastIndexOf("<", m.index); return html.slice(at, html.indexOf(">", m.index) + 1) }

const occurrences = (hay: string, needle: string) => (needle ? hay.split(needle).length - 1 : 0)

async function main() {
  console.log(`\nwave159-xa-guard — the agent home and the coaching screen (modules from ${AT_BASE ? ROOT : "this tree"})`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  F.React = React; G.React = React
  const render = (el: any): string => { const e = console.error; console.error = () => {}; try { return renderToStaticMarkup(el) } catch (x) { return `<render-threw>${String((x as Error)?.message ?? x).slice(0, 200)}</render-threw>` } finally { console.error = e } }
  const h = React.createElement
  fresh()
  const PAGE = code("app/dashboard/agent/page.tsx")

  // ═══ A. ONE PLACE PER FACT ═════════════════════════════════════════════════════════════════════════════════════════════
  section("A · agent home: the queue folds the next best action's deal; one commission figure; one approvals count; one refresh")
  {
    // A1 — the brief carries the deal its first priority is about (a task's own transaction_id)
    const BR = await load("lib/intelligence/user-type-briefs/index.ts")
    const genBrief = fn(BR, "generateUserTypeBrief")
    const DEAL = id("f2", 2), TASK = id("9", 1), CONTACT = id("8", 1)
    const brief = async (actions: any[]) => {
      fresh({ tasks: [{ id: TASK, brokerage_id: BA, transaction_id: DEAL, title: "Ask the lender to order the appraisal for 157 Tidewater Drive", status: "pending", assigned_to_agent_id: AAG, due_date: today }] })
      F.briefing = { user_id: UAG, agent_id: AAG, brokerage_id: BA, briefing_date: today, summary: "One task today.", hot_leads: [], tasks_overdue: 0, deals_at_risk: [], market_pulse: "", generated_at: `${today}T08:00:00.000Z`, top_priority_actions: actions }
      return genBrief ? ((await as(UAG, () => genBrief({ userType: "agent", userId: UAG, brokerageId: BA }))) as any) : null
    }
    const onTask = await brief([{ priority: "high", action: "Ask the lender to order the appraisal for 157 Tidewater Drive", context: "Due Dec 24", entity_type: "task", entity_id: TASK, action_type: "complete_task" }])
    const onDeal = await brief([{ priority: "high", action: "Open the deal", context: "c", entity_type: "transaction", entity_id: DEAL, action_type: "view_transaction" }])
    const onContact = await brief([{ priority: "high", action: "Call Bea", context: "c", entity_type: "contact", entity_id: CONTACT, action_type: "open_contact" }])
    check("[control] the agent brief builds over the in-memory book (a blind build would pass anything)", !!onTask?.priorities?.length && !!onDeal?.priorities?.length, BR.__err ?? onTask)
    check("A1 NEGATIVE (red at base) — a task priority carries the deal its task is on (BriefPriority.transactionId = tasks.transaction_id), so the page knows which queue items it covers",
      onTask?.priorities?.[0]?.transactionId === DEAL, onTask?.priorities?.[0] ?? "no brief")
    check("A1 NEGATIVE (red at base) — a deal priority carries its own id; a contact priority carries none (nothing is folded under it)",
      onDeal?.priorities?.[0]?.transactionId === DEAL && (onContact?.priorities?.[0]?.transactionId ?? null) === null, [onDeal?.priorities?.[0]?.transactionId, onContact?.priorities?.[0]?.transactionId])

    const AQ = await load("app/dashboard/agent/components/agent-action-queue-card.tsx")
    const split = fn(AQ, "splitCoveredItems")
    const items = [{ id: "dh", transactionId: DEAL }, { id: "pe", transactionId: id("f2", 3) }, { id: "lh", transactionId: null }]
    const folded = split ? split(items, DEAL) : null
    const none = split ? split(items, null) : null
    check("A2 NEGATIVE (red at base) — the Action Queue folds the item on the next best action's deal and keeps the rest in view",
      !!folded && folded.covered.map((i: any) => i.id).join() === "dh" && folded.shown.map((i: any) => i.id).join() === "pe,lh", folded ?? absent("splitCoveredItems"))
    check("A2 POSITIVE CONTROL no deal on the next best action (or none read) folds nothing", !!none && none.covered.length === 0 && none.shown.length === 3, none)
    const AQc = code("app/dashboard/agent/components/agent-action-queue-card.tsx")
    // WORDING MOVED (pass 12 rescore, 2026-12-28): the one line now NAMES how many items it folds ("2 more items on the same deal
    // as your next best action above") in both cases — "Covered by your next best action above." alone said nothing to act on.
    // The rule held here is unchanged: folded under a <details>, one line, every covered item still rendered.
    check("A2 NEGATIVE (red at base) — folded, not deleted: the covered items stay one tap away under a <details>, and with nothing else ranked the card is one line that names how many items it folds",
      /<details[^>]*data-queue-covered=/.test(AQc) && /covered\.length === 1 \? "1 more item" : `\$\{covered\.length\} more items`\} on the same deal as your next best action above/.test(AQc) && !/"Covered by your next best action above\."/.test(AQc) && /covered\.map\(\(item, i\) => renderItem\(item/.test(AQc) && /shown\.map\(\(item, idx\) => renderItem\(item, idx\)\)/.test(AQc))
    check("A2 NEGATIVE (red at base) — the page hands the queue the deal of Today's focus' first priority (the next best action)",
      /<AgentActionQueueCard coveredDealId=\{userTypeBrief\?\.priorities\?\.\[0\]\?\.transactionId \?\? null\} \/>/.test(PAGE), /<AgentActionQueueCard[^>]*>/.exec(PAGE)?.[0])

    // A3 — Business Intelligence: the radar's two figures are not printed again; the soonest closing is its row
    const FIN = await load("app/dashboard/agent/components/agent-financial-intelligence.tsx")
    const Fin = fn(FIN, "AgentFinancialIntelligence")
    const deal = { id: DEAL, address: "157 Tidewater Drive", closeDate: "2027-01-07", figure: { amount: 13380, basis: "estimated" } }
    const finProps = { pendingGCI: 13380, pendingNote: null, ytdGCI: 22572, ytdNote: null, pendingDeals: [deal], awaitingPayout: [], monthlyExpenses: [], loading: false }
    const vFin = Fin ? visible(render(h(Fin, finProps))) : ""
    const vFinExp = Fin ? visible(render(h(Fin, { ...finProps, monthlyExpenses: [{ amount: 1200, category: "marketing", description: "Mailers" }] }))) : ""
    check("[control] the Business Intelligence card renders its escrow row", vFin.includes("157 Tidewater Drive") && !/render-threw/.test(vFin), vFin.slice(0, 200) || FIN.__err)
    check("A3 NEGATIVE (red at base) — the deal's $13,380 is printed ONCE on the card (its escrow row): no \"Pending Commission\" or \"YTD Gross Income\" tile repeating the radar, no \"Net Pipeline Value\" equal to it",
      occurrences(vFin, "$13,380") === 1 && !/Pending Commission|YTD Gross Income|Net Pipeline Value/.test(vFin) && !vFin.includes("$22,572"), { n: occurrences(vFin, "$13,380"), v: vFin.slice(0, 400) })
    check("A3 NEGATIVE (red at base) — the soonest closing is its own escrow row (\"Jan 7 · in N days\"), not a second blue box repeating the row",
      !/Soonest expected closing/.test(vFin) && /Jan 7 · (in \d+ days?|closes today|\d+ days? past that date)/.test(vFin) && occurrences(vFin, "Jan 7") === 1, vFin.slice(0, 400))
    check("A3 POSITIVE CONTROL with an expense, \"Net Pipeline Value\" is a different number and is drawn ($13,380 − $1,200 = $12,180), with the expense bar (wave159-sa D8)",
      /Net Pipeline Value/.test(vFinExp) && vFinExp.includes("$12,180") && /against this month's expenses/.test(vFinExp), vFinExp.slice(0, 400))
    const RA = code("app/dashboard/agent/components/agent-operating-radar.tsx")
    check("A3 POSITIVE the survivor holds both figures: the radar's \"Pending Commission\" and \"YTD Gross\" tiles, with their reason when nothing is recorded",
      /label: 'Pending Commission'/.test(RA) && /label: 'YTD Gross'/.test(RA) && /stats\.pendingGCINote/.test(RA) && /stats\.ytdGCINote/.test(RA))

    // A4 — the time-saved card names no second count
    const TV = await load("lib/intelligence/time-to-value-radar.ts")
    const line = fn(TV, "composeTimeToValueLine") ? (o: any) => String(TV.composeTimeToValueLine({ hoursSaved: 0, minutesSaved: 0, counts: {} }, o)) : null
    const three = line ? line({ draftsWaiting: 0, approvalsWaiting: 3 }) : ""
    check("A4 NEGATIVE (red at base) — with 3 approvals waiting the time-saved line points at them (\"waiting for your approval above\") and does not restate the count Today's focus prints",
      /waiting for your approval above/.test(three) && !/\b\d+ items? (is|are) waiting/.test(three) && !/nothing is/.test(three), three || TV.__err)
    check("A4 POSITIVE CONTROL an empty queue still says \"nothing is waiting for your approval\"; a refused one claims neither (wave159-ta A2's rule)",
      !!line && /nothing is waiting for your approval/.test(line({ draftsWaiting: 0, approvalsWaiting: 0 })) && !/nothing is|waiting for your approval above/.test(line({ draftsWaiting: 0, approvalsWaiting: null })))

    // A5 — the briefing link is Today's focus' last line; one refresh
    const CS = await load("app/dashboard/agent/components/agent-command-strip.tsx")
    const Strip = fn(CS, "AgentCommandStrip")
    const stripIn = Strip ? render(h(Strip, { briefing: {}, onRefreshBriefing: () => {}, refreshing: false, bookSize: { contacts: 9, activeDeals: 1 }, inFocusCard: true })) : ""
    const stripOut = Strip ? render(h(Strip, { briefing: {}, onRefreshBriefing: () => {}, refreshing: false, bookSize: { contacts: 9, activeDeals: 1 } })) : ""
    check("A5 NEGATIVE (red at base) — inside Today's focus the briefing line keeps \"View full briefing →\" and draws NO second refresh button",
      /View full briefing/.test(visible(stripIn)) && !/aria-label="Refresh briefing"/.test(stripIn), stripIn.slice(0, 300))
    check("A5 POSITIVE CONTROL standing alone (no brief yet), the strip keeps its own refresh", /aria-label="Refresh briefing"/.test(stripOut))
    const FC = await load("app/components/shell/todays-focus-card.tsx")
    const Card = fn(FC, "TodaysFocusCard")
    const one = { userId: "u", userType: "agent", brokerageId: BA, briefingDate: "2026-12-24", summary: "One thing today.", generatedAt: "2026-12-24T08:00:00Z", priorities: [{ id: "call-1", title: "Call Bea", body: "b", severity: "low" }], metrics: [] }
    const withFooter = Card ? render(h(Card, { brief: one, footer: h("span", null, "FOOTER-MARK") })) : ""
    const foot = /<div[^>]*data-focus-footer=""[^>]*>([\s\S]*?)<\/div>/.exec(withFooter)
    check("A5 NEGATIVE (red at base) — Today's focus draws a caller's footer as its own last line, inside the card", !!foot && /FOOTER-MARK/.test(foot[1]) && withFooter.lastIndexOf("FOOTER-MARK") > withFooter.indexOf("data-next-best-action"), foot?.[0] ?? withFooter.slice(-300))
    check("A5 POSITIVE CONTROL with no footer (every other role's caller) nothing is added", !!Card && !/data-focus-footer/.test(render(h(Card, { brief: one }))))
    check("A5 NEGATIVE (red at base) — the page puts the strip in Today's focus' footer (inFocusCard) and draws it alone only when the brief or the briefing is missing",
      /footer=\{briefing \? \(\s*<AgentCommandStrip[\s\S]{0,400}?inFocusCard\s*\/>/.test(PAGE) && /\{!\(userTypeBrief && briefing\) && \(\s*<AgentCommandStrip/.test(PAGE))
    const refreshFocus = /const handleRefreshFocus = useCallback\(async \(\) => \{([\s\S]*?)\}, \[/.exec(PAGE)?.[1] ?? ""
    check("A5 NEGATIVE (red at base) — ONE refresh: Today's focus' button writes the briefing again and re-reads the brief (it did what the strip's button did, and more)",
      /await handleRefreshBriefing\(\)/.test(refreshFocus) && /await handleRefreshUserTypeBrief\(\)/.test(refreshFocus) && /onRefresh=\{briefing \? handleRefreshFocus : handleRefreshUserTypeBrief\}/.test(PAGE), refreshFocus.slice(0, 200))
  }

  // ═══ B. IDENTITY, SUBSTANCE, RESPONSIVE, CORRECTNESS ═══════════════════════════════════════════════════════════════════
  section("B · agent home: a compact Smarter row; no empty tile cell; a podcast tile that says what it does; the heart in its sentence; columns per list; the share's source; the empty CRM's step")
  {
    const SW = code("app/components/dashboard/smarter-widget/smarter-widget.tsx")
    const cardTag = /<Card className="([^"]*)"[^>]*>/.exec(SW)
    check("B1 NEGATIVE (red at base) — \"Smarter This Week\" is ONE compact row: the card is padded once (py-0 gap-0) and has no header band over its tiles",
      !!cardTag && /\bpy-0\b/.test(cardTag[1]) && /\bgap-0\b/.test(cardTag[1]) && /data-smarter-compact=""/.test(cardTag[0]) && !/<CardHeader/.test(SW) && /sm:flex-row/.test(SW), cardTag?.[0] ?? "no Card tag")
    check("B1 POSITIVE CONTROL the finder reads the old tinted card (a header over a content block) as not compact", /<CardHeader/.test("<Card className=\"border-purple-200\">\n<CardHeader className=\"pb-3\">"))
    check("B1 POSITIVE (wave159-ta A4 holds) — a tile draws an arrow only with a trend, and \"none last week\" when the count started this week",
      /metric\.deltaPercent != null \? \(\s*<span[\s\S]{0,200}<TrendIcon/.test(SW) && /none last week/.test(SW) && /data-smarter-tiles=\{shown\.length\}/.test(SW))

    const SP = code("app/dashboard/agent/components/agent-superpowers-panel.tsx")
    const tiles = (SP.match(/\biconColor:\s*"/g) ?? []).length
    check("[control] the Superpowers panel has an odd number of tiles (the empty cell exists to be filled)", tiles % 2 === 1 && tiles >= 3, tiles)
    check("B2 NEGATIVE (red at base) — an odd last tile takes the whole row (no empty cell beside \"Podcast Engine\")",
      /className="grid grid-cols-2 gap-3 \[&>\*:last-child:nth-child\(odd\)\]:col-span-2"/.test(SP))
    check("B3 NEGATIVE (red at base) — the podcast tile says what the dialog does (a market update the agent writes, as an episode), not \"this market insight\" (no insight is on the card)",
      !/this market insight/i.test(SP) && /description: "Turn a market update you write into a podcast episode for your sphere"/.test(SP) && /category: 'market_update'/.test(SP))
    const LT = code("app/dashboard/agent/components/agent-lifetime-customers-panel.tsx")
    const HEART_ALONE = /data-lifetime-empty="">\s*<Heart\b/
    check("B4 NEGATIVE (red at base) — the empty lifetime line carries its heart INSIDE the sentence, so a wrap can never leave the icon alone on a line",
      LT.length > 0 && !HEART_ALONE.test(LT) && /<span className="min-w-0"><Heart [^>]*\/><span className="font-medium text-foreground">Lifetime customers:<\/span>/.test(LT))
    check("B4 POSITIVE CONTROL the finder sees the old row (the heart as the wrapping row's first child)", HEART_ALONE.test('data-lifetime-empty="">\n        <Heart aria-hidden="true" />'))
    const GRID3 = /<div className="grid grid-cols-1 md:grid-cols-3 gap-4">/
    check("B5 NEGATIVE (red at base) — the gameplan has as many columns as lists it holds (one list at 768 was a third of the card)",
      !GRID3.test(PAGE) && /\{ 3: "md:grid-cols-3", 2: "md:grid-cols-2" \}[\s\S]{0,120}\[gameplan\.people_to_call, gameplan\.deals_to_protect, gameplan\.content_to_post\]\.filter\(\(l\) => l\?\.length > 0\)\.length\]/.test(PAGE))
    check("B5 POSITIVE CONTROL the finder sees the fixed three-column grid", GRID3.test('<div className="grid grid-cols-1 md:grid-cols-3 gap-4">'))
    check("B5 POSITIVE (wave159-ta A5 holds) — the empty gameplan's condition and sentence are unchanged",
      PAGE.includes("!(gameplan.people_to_call?.length > 0) && !(gameplan.deals_to_protect?.length > 0) && !(gameplan.content_to_post?.length > 0) && !gameplan.ai_summary && nextActions.length === 0 ?"))
    const CO = code("lib/agent-action-queue/composer.ts")
    const note = /function atRiskNote\([\s\S]*?\n\}/.exec(CO)?.[0] ?? ""
    check("B6 NEGATIVE (red at base) — the at-risk share says where it comes from: \"70% of $13,380 at risk (high-severity finding)\", never a bare 70% beside a health score of 67",
      /% of \$\$\{[^}]+\} at risk \(\$\{sev\}-severity finding\)/.test(note) && /severityImpactMultiplier\(sev\)/.test(note), note.slice(0, 300) || "atRiskNote not found")
    check("B6 POSITIVE CONTROL the finder rejects the old note", !/at risk \(\$\{sev\}-severity finding\)/.test("return `${Math.round(severityImpactMultiplier(sev) * 100)}% of $${full} at risk — ${basis}`"))
    const OJ = await load("lib/kernel/onboarding-journey.ts")
    const plan = fn(OJ, "buildDailyActionPlan")
    const step = (n: number) => plan ? (plan({ agentName: "Jordan", dayInProgram: 4, phase: 1, pendingSteps: [], contactsToFollow: n, activePipeline: 0 }).priorityTasks as any[]).find((t) => t.title === "Start your pipeline")?.detail ?? "" : ""
    check("B7 NEGATIVE (red at base) — with NO contact the journey's step says to add one first (it said \"Reach out to contacts in your CRM\" over \"No contacts yet\")",
      step(0) === "Add your first contact, then log your first buyer or seller consultation." && !/Reach out to contacts/.test(step(0)), step(0) || OJ.__err)
    check("B7 POSITIVE CONTROL with contacts the step still says to reach out to them", /^Reach out to contacts in your CRM/.test(step(3)), step(3))
  }

  // ═══ C. COACHING ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · coaching: a deal at risk leads the column; one focus title; the open task's tense worked out today; no chip on a strength")
  {
    const CC = await load("app/dashboard/coaching/coaching-dashboard-client.tsx")
    const Client = fn(CC, "CoachingDashboardClient")
    const playbook = (headline: string, next: string) => ({ coaching_headline: headline, suggested_talking_points: ["What is the most you would pay?"], common_objections: [], next_action_prompt: next, success_signals: ["Price ceiling agreed"], risk_signals: ["Pre-approval older than 60 days"] })
    const report = {
      id: "r1", overall_score: 68, score_basis: "Weekly coaching score: starts at 92 …", headline: "2 things to fix this week",
      wins: ["2 closings booked this year."], gaps: ["Only 33% of your assigned training is complete (1 of 3)."],
      top_recommendation: "Your buyer consultation score is 40/100, and we flag anything at 60/100 or below.", recommended_actions: [], deal_focus: "", created_at: "2026-12-24T12:00:00Z",
      focus_is_fix: true, focus_door: { label: "Open your training in the Academy", href: "/academy" },
      why_this_focus: "Chosen over assigned training (33%) because that rests on only 3 assigned lessons so far.",
    }
    const finding = (severity: string, extra: Record<string, unknown> = {}) => ({ id: `i-${severity}`, severity, issue_detected: "Appraisal is not ordered, and the deal is set to close Jan 7.", ai_recommendation: null, created_at: "2026-12-23T12:00:00Z", ...extra })
    const props = {
      agentId: id("c", 2), brokerageId: BA, userId: UAG, weeklyReport: report, moments: [], teamMoments: null, sellerCoaching: [],
      buyerCoaching: [{ contact: { id: "b1", first_name: "Grace", last_name: "Abernathy", buyer_stage: "BUYER_OFFER_ELIGIBLE", contact_persona: null }, coaching: playbook("Prepare the offer", "Confirm the price ceiling.") }],
      interventions: [finding("high")], interventionsUnread: false, suggestions: [], aiOff: null,
      callCoachingTips: [
        { category: "objection_handling", priority: "high", tip: "You answered the rate objection with a number first.", improvement_area: "Handling objections" },
        { category: "strength", priority: "low", tip: "Strong open on the Delgado call.", improvement_area: "What is working" },
        { category: "rapport", priority: "low", tip: "Ask one more question before the pitch.", improvement_area: "Rapport and empathy" },
      ],
    }
    const html = Client ? render(h(Client, props)) : ""
    const v = visible(html)
    check("[control] the coaching client renders (a blind render would pass anything)", !!Client && !/render-threw/.test(html) && /Weekly Report/.test(v), html.slice(0, 200) || CC.__err)
    const at = (s: string, txt: string) => s.indexOf(txt)
    check("C1 NEGATIVE (red at base) — a HIGH finding leads the report column: \"Interventions (1)\" comes before \"Weekly Report\", still before \"Stage Playbooks\"",
      at(v, "Interventions (1)") > 0 && at(v, "Interventions (1)") < at(v, "Weekly Report") && at(v, "Weekly Report") < at(v, "Stage Playbooks"), { int: at(v, "Interventions (1)"), rep: at(v, "Weekly Report"), play: at(v, "Stage Playbooks") })
    const crit = Client ? visible(render(h(Client, { ...props, interventions: [finding("critical")] }))) : ""
    const med = Client ? visible(render(h(Client, { ...props, interventions: [finding("medium")] }))) : ""
    check("C1 NEGATIVE (red at base) — a CRITICAL finding leads it too", at(crit, "Interventions (1)") > 0 && at(crit, "Interventions (1)") < at(crit, "Weekly Report"))
    check("C1 POSITIVE CONTROL a MEDIUM finding stays under the report (wave159-ub C1's place): after \"Generate New Report\", before \"Stage Playbooks\"",
      at(med, "Generate New Report") > 0 && at(med, "Interventions (1)") > at(med, "Generate New Report") && at(med, "Interventions (1)") < at(med, "Stage Playbooks"))
    check("C1 POSITIVE the card is drawn ONCE either way (one card, two places)", occurrences(html, "data-coaching-interventions") === 1 && occurrences(Client ? render(h(Client, { ...props, interventions: [finding("medium")] })) : "", "data-coaching-interventions") === 1)
    check("C2 NEGATIVE (red at base) — the focus is titled \"Coaching focus this week\" (\"Fix first\" claimed first place over a deal at risk); the rest is still \"Also to fix\"",
      /Coaching focus this week/.test(v) && !/Fix first/.test(v) && /Also to fix/.test(v), v.slice(at(v, "Chosen") - 200, at(v, "Chosen")))
    const AC = await load("lib/kernel/agent-coaching.ts")
    const compose = fn(AC, "composeCoachingBrief")
    const stats = { agentId: "a", name: "Dana", ytdGci: 0, closings: 0, activeDeals: 0, avgHealthScore: null, tours: 0, offers: 0, appointments: 0, noShows: 0, staleContacts: 0,
      lessonsAssigned: 3, lessonsCompleted: 1, educationCompletionPct: 33, competencyGaps: [{ skill: "buyer_consultation", label: "Buyer consultation", score: 40, evidence: "e" }] }
    const focus = compose ? String((compose(stats) as any).focusThisWeek ?? "") : ""
    check("C3 NEGATIVE (red at base) — the focus says no \"Do this first:\" under that title: \"Your buyer consultation score is 40/100, and we flag anything at 60/100 or below. Take the Academy module assigned for it this week.\"",
      focus === "Your buyer consultation score is 40/100, and we flag anything at 60/100 or below. Take the Academy module assigned for it this week.", focus || AC.__err)
    const task = { id: id("9", 1), title: "Ask the lender to order the appraisal for 157 Tidewater Drive", due_words: "Overdue — was due Dec 24", overdue: true }
    const withTask = Client ? render(h(Client, { ...props, interventions: [finding("high", { open_task: task })] })) : ""
    const taskLine = /<p[^>]*data-intervention-task=""[^>]*>([\s\S]*?)<\/p>/.exec(withTask)
    check("C4 NEGATIVE (red at base) — under the finding, its deal's open task with the tense worked out today: \"Overdue — was due Dec 24: Ask the lender to order the appraisal …\", linked to the task",
      !!taskLine && visible(taskLine[1]) === "Overdue — was due Dec 24: Ask the lender to order the appraisal for 157 Tidewater Drive" && taskLine[1].includes(`href="/dashboard/tasks/${task.id}"`) && /text-red-700/.test(taskLine[1]), taskLine?.[0] ?? withTask.slice(at(withTask, "Appraisal is not"), at(withTask, "Appraisal is not") + 400))
    check("C4 NEGATIVE (red at base) — a finding with nothing stored beyond its issue draws no empty recommendation paragraph; with no open task, no task line",
      (() => { const card = html.slice(html.indexOf("data-coaching-interventions"), html.indexOf("Mark resolved")); return /Appraisal is not ordered/.test(card) && !/data-intervention-task/.test(card) && !/<p class="[^"]*"><\/p>/.test(card) })())
    const CP = code("app/dashboard/coaching/page.tsx")
    const reader = /const interventionsWithTasks = await \(async \(\) => \{([\s\S]*?)\n  \}\)\(\)/.exec(CP)?.[1] ?? ""
    check("C4 NEGATIVE (red at base) — the page reads the open task on each finding's OWN deal for the session's agent and tenant, words it with the briefing's one rule on the brokerage's day, and hands it on",
      /\.from\("tasks"\)\.select\("id, title, due_date, transaction_id"\)\.eq\("brokerage_id", brokerageId\)\.eq\("assigned_to_agent_id", agentId\)/.test(reader) && /\.in\("transaction_id", dealIds\)\.neq\("status", "completed"\)/.test(reader)
      && /taskDueWords\(t\.due_date, today\)/.test(reader) && /isTaskOverdue\(t\.due_date, today\)/.test(reader) && /tenantLocalDay\(/.test(reader) && /if \(tasksRes\.error\)/.test(reader) && /interventions=\{interventionsWithTasks\}/.test(CP), reader.slice(0, 300) || "reader not found")
    const DBG = await load("lib/intelligence/daily-briefing-generator.ts")
    check("C4 POSITIVE the words it uses are the one rule's (wave159-r1-fq13 R11): Dec 24 due, read on Dec 25 → \"Overdue — was due Dec 24\"; read on Dec 24 → \"Due Dec 24\"",
      fn(DBG, "taskDueWords")?.("2026-12-24", "2026-12-25") === "Overdue — was due Dec 24" && fn(DBG, "taskDueWords")?.("2026-12-24", "2026-12-24") === "Due Dec 24")
    const FX = await load("scripts/preview/fixtures.ts")
    const db = fn(FX, "buildFixtures") ? (await as(null, async () => FX.buildFixtures())) as any : null
    const row = (db?.proactive_interventions ?? []).find((r: any) => /Appraisal is not ordered/.test(String(r.issue_detected)))
    const STORED_DATE = /\bdue (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}\b/
    check("[control] the fixture builds with the appraisal finding (a blind build would pass anything)", !!row, FX.__err ?? "no finding")
    check("C5 NEGATIVE (red at base, FIXTURE) — the stored finding holds no task due date (a stored sentence cannot keep its tense); it carries what the live writer stores (deal-health-scan: the narrative or null)",
      !!row && !STORED_DATE.test(String(row.ai_recommendation ?? "")) && !String(row.ai_recommendation ?? "").includes("covers this"), row?.ai_recommendation)
    check("C5 POSITIVE CONTROL the date finder matches pass 8's sentence", STORED_DATE.test("Your open task “Ask the lender to order the appraisal for 157 Tidewater Drive” covers this — due Dec 24."))
    const tipBox = (txt: string) => { const i = html.indexOf(txt); return i < 0 ? "" : html.slice(html.lastIndexOf('<div class="rounded-lg border bg-card p-3"', i), i) }
    check("C6 NEGATIVE (red at base) — a STRENGTH wears no priority chip (it wore \"Low\", as if it were a problem); a note to work on keeps its chip",
      !!tipBox("Strong open on the Delgado call.") && !/data-tip-priority|>low</i.test(tipBox("Strong open on the Delgado call.")) && /data-tip-priority/.test(tipBox("You answered the rate objection")), tipBox("Strong open on the Delgado call.").slice(0, 400))
    check("C6 NEGATIVE (red at base) — a LOW note reads low (muted), not amber like medium", /data-tip-priority/.test(tipBox("Ask one more question")) && !/amber/.test(tipBox("Ask one more question")), tipBox("Ask one more question").slice(0, 400))
    const off = Client ? render(h(Client, { ...props, aiOff: { line: "AI is turned off.", supportHref: null } })) : ""
    const goalTab = [...off.matchAll(/<button[^>]*role="tab"[^>]*>[\s\S]*?<\/button>/g)].map((m) => m[0]).find((b) => /Goal Coaching/.test(b)) ?? ""
    check("C7 NEGATIVE (red at base) — AI off, the disabled goal tab still READS (full opacity, muted text) and says why (\"Goal Coaching (AI off)\")",
      /\sdisabled=""/.test(goalTab) && /disabled:opacity-100/.test(goalTab) && visible(goalTab) === "Goal Coaching (AI off)", goalTab.slice(0, 300))
    check("C7 POSITIVE CONTROL AI on, the tab is offered with its plain name", /Goal Coaching/.test(html) && !/\(AI off\)/.test(visible(html)))
    const whyTag = openTag(html, /Chosen over assigned training/)
    const srcTag = openTag(html, /data-weekly-report-source/)
    check("C8 NEGATIVE (red at base) — the report's helper lines are 14 px (the why and the report's source line were 12 px grey)", /\btext-sm\b/.test(whyTag) && /\btext-sm\b/.test(srcTag) && !/\btext-xs\b/.test(whyTag + srcTag), [whyTag, srcTag])
    const CCraw = read("app/dashboard/coaching/coaching-dashboard-client.tsx").split("\n"), CPraw = read("app/dashboard/coaching/page.tsx").split("\n")
    // WORDING MOVED (F7 added one line to page.tsx): the page cites are 60 / 132 / 174.
    const citesStand = (client: string[], page: string[]) => (client[750] ?? "").includes("weeklyReport.next_plan.label") && /getAgentWeeklyReport/.test(page[59] ?? "") && /getBuyerCoaching/.test(page[131] ?? "") && /listMyCoachingMoments/.test(page[173] ?? "")
    check("C9 POSITIVE the retrospective's cites on these two files still stand on their lines (test:wave159-za): client 751 next_plan.label; page 60 / 132 / 174", citesStand(CCraw, CPraw))
    check("C9 CONTROL a pin one line off is caught", !citesStand(CCraw, ["", ...CPraw]) && !citesStand(["", ...CCraw], CPraw))
  }

  // ═══ G. REGISTRATION ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("G · this guard runs in the chain, once, after test:wave159-vf")
  {
    const pkg = (() => { try { return JSON.parse(read("package.json")) } catch { return {} } })() as { scripts?: Record<string, string> }
    const chain = pkg.scripts?.guard ?? ""
    const placedOnceAfterVf = (c: string) => {
      const steps = c.split("&&").map((s) => s.trim().replace(/^npm run (-s )?/, ""))
      const at = steps.reduce<number[]>((acc, s, i) => (s === "test:wave159-xa" ? [...acc, i] : acc), [])
      const vf = steps.indexOf("test:wave159-vf")
      return at.length === 1 && vf >= 0 && vf < at[0]
    }
    check("G1 NEGATIVE (red at base) — test:wave159-xa exists and runs this file", /tsx scripts\/wave159-xa-guard\.ts/.test(pkg.scripts?.["test:wave159-xa"] ?? ""))
    check("G1 NEGATIVE (red at base) — the guard chain runs it exactly once, after test:wave159-vf", placedOnceAfterVf(chain))
    check("G1 POSITIVE CONTROL — absent, doubled and before-vf chains are each refused; a step between them is accepted",
      !placedOnceAfterVf("npm run test:a && npm run test:wave159-vf") &&
      !placedOnceAfterVf("npm run test:wave159-vf && npm run test:wave159-xa && npm run test:wave159-xa") &&
      !placedOnceAfterVf("npm run test:wave159-xa && npm run test:wave159-vf") &&
      placedOnceAfterVf("npm run test:wave159-vf && npm run test:wave159-wk && npm run test:wave159-xa"))
  }

  console.log(`\nBLIND SPOTS: no browser — widths, wraps and folds are judged on class tokens and DOM order; effects do not run (self-loading cards judged by their pure rules and stripped source); the agent page and the coaching page's read are read from stripped source; the header chip at 1280 is shell (CROSS-LANE in 159XA.md).`)
  console.log(`\n${failed === 0 ? "WAVE159_XA_OK" : "WAVE159_XA_FAIL"} — ${passed} passed, ${failed} failed${AT_BASE ? " (BASE tree)" : ""}`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_XA_FAIL — the guard itself threw"); process.exit(1) })
