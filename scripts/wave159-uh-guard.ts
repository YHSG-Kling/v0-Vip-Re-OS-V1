#!/usr/bin/env tsx
/**
 * scripts/wave159-uh-guard.ts — test:wave159-uh · wave 159 round QZ (screen pass 7), fix lane UH: the AI Command Center
 * (/dashboard/admin/command-center) as the brokerage OWNER and as a TEAM LEAD, judged on the defects the independent review named
 * (scores-p6, score-R1 — "command-center-owner" and "command-center-teamlead", and its "Unresolved" note).
 *
 *   U1  CORRECTNESS — "0 sends held for review in the last 30 days" sat beside two drafts held for review right now. The number
 *       is the accuracy gate's ledger (lib/managers/accuracy-gate.ts recordAccuracyGateHold → self_heal_events): AUTOMATIC sends
 *       the accuracy check held back. The words now say that, and an unreadable ledger says "could not be counted" instead of 0.
 *   U2  TASK — the board's five summary tiles restated the approvals and the roster; deleted, every number still stated once.
 *   U3  TASK / CORRECTNESS — the standup's summary restated "Handled automatically — N actions" and "N managers reporting" beside
 *       "N managers on duty"; a review seat's standup said "need you" beside "Waiting on you: 0".
 *   U4  SUBSTANCE — "Money at risk — Not measured" filled a glance tile and a hero cell; drawn only when it says something.
 *   U5  RESPONSIVE — the ad's landing address was cut to "https://larkhaven.example/h…"; it wraps.
 *   U6  CORRECTNESS — "Ranked by urgency, every area" above three areas nobody checked for the team.
 *   U7  IDENTITY — the eyebrow "COMMAND CENTER ·" left the dot dangling and the tenant orphaned on a phone.
 *   U8  TASK — a red "Overdue: 1" chip under "Decisions for you 0" (team lead); it rides, neutral, on "Waiting on someone else".
 *   U9  TASK — one destination, one label: "See your agents" (hero) and "Open your team" (card) named the team page twice.
 *   U10 IDENTITY — the static scope chip drew as a full-width bar at 390; the on-duty cards were ~120 px towers on an 1100 px row;
 *       the board sat on its own 24 px gutter and max-w-6xl under the panel's 16 px / full width; the others-decide and setup
 *       heroes filled ~60% of their cards at 1440.
 *   U11 THE UNRESOLVED NOTE — who decides a marketing piece, and in what order: the page names the Command Center door's roster
 *       exactly (derived from AGENT_ACTION_APPROVER_USER_TYPES), and says no order is set — the code facts that sentence rests
 *       on are read from stripped source (the door's gate, the Approvals page's reach rule, the one pending vocabulary).
 *
 * Every check names what it proves; every absence claim has a POSITIVE CONTROL (the finder recognises the defect in a specimen of
 * the old markup or a mutated copy of the source).
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-uh-guard.ts
 * Red at base:  W159UH_ROOT=<a tree at the base commit> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-uh-guard.ts
 *               (lane UH proved it on its OWN tree before the change — the edits stashed, this file kept.)
 * Harness: scripts/wave159-ta-guard.ts's — client components render through react-dom/server, every server action stubbed, the
 * Supabase clients inert (nothing is called, nothing reaches a database).
 *
 * BLIND SPOTS (published beside the numbers): no browser runs here — the layout claims (wrapping, a chip sized to its words,
 * cards that share a row, two columns from @3xl, the gutter) are judged on the class tokens they rest on, not on measured pixels;
 * page.tsx is too large to render in this harness, so its wiring (the hero's team link, the gutters) is read from stripped
 * source; the "no order" claim is proved by the two doors reading ONE pending vocabulary and by neither door's gate naming the
 * other's decision — a third door outside these files is not judged; the decision card's "Confidence: Not scored" row is NOT
 * changed (test:wave159-zc Z01 holds every card to carrying the manager's confidence — see report 159UH, OWNER).
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159UH_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd() || process.env.W159UH_BASE === "1"
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 90)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))
/** comments AND string contents blanked — for scans that look for code tokens only. */
const tokens = (f: string) => blankStrings(stripComments(raw(f)))

// ── seams: the modules load from ROOT; Next-only specifiers, server actions and the Supabase clients are inert ─────────────
const G = globalThis as any
G.__UH = { React: null as any }
const S = "globalThis.__UH"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const INERT_CLIENT = `(() => { const refuse = () => { throw new Error("the guard reaches no database") }; return new Proxy({}, { get: () => refuse }) })()`
const BY_URL: Record<string, string> = {
  "lib/supabase/server.ts": `export async function createClient(){ return ${INERT_CLIENT} }; export async function createServerClient(){ return ${INERT_CLIENT} }`,
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${INERT_CLIENT} }`,
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/admin/command-center'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }",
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
    const key = Object.keys(BY_URL).find((k) => path === realUrl(k))
    if (key) return { url: dataUrl(BY_URL[key]), shortCircuit: true }
    return r
  },
})
G.fetch = async () => { throw new Error("network blocked by the guard") }
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&ldquo;|&rdquo;/g, '"').replace(/\s+/g, " ").trim()
/** The opening tag of the first element carrying `attr`. */
const tagWith = (html: string, attr: RegExp) => [...html.matchAll(/<[a-z0-9]+\b[^>]*>/g)].map((m) => m[0]).find((t) => attr.test(t)) ?? ""
const classOf = (tag: string) => (/class="([^"]*)"/.exec(tag)?.[1] ?? "").replace(/&amp;/g, "&").replace(/&gt;/g, ">").replace(/&lt;/g, "<")
const hasClass = (cls: string, c: string) => cls.split(/\s+/).includes(c)

const P = {
  CC: "app/dashboard/admin/command-center/command-center-client.tsx",
  EF: "app/dashboard/admin/command-center/exceptions-first-panel.tsx",
  CARD: "app/dashboard/admin/command-center/autonomy-accuracy-card.tsx",
  QRC: "app/dashboard/admin/command-center/quarterly-review-card.tsx",
  SW: "app/dashboard/admin/command-center/scope-switcher.tsx",
  PAGE: "app/dashboard/admin/command-center/page.tsx",
  AG: "lib/managers/accuracy-gate.ts",
  EXC: "lib/kernel/exceptions-first.ts",
  ROLES: "lib/auth/resolve-user-role.ts",
}

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__UH.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  console.log(`wave159-uh-guard — tree: ${ROOT}${AT_BASE ? " (BASE)" : ""}`)

  const [AG, CARD, EF, CC, QRC, SW, EXC, ROLES] = await Promise.all([P.AG, P.CARD, P.EF, P.CC, P.QRC, P.SW, P.EXC, P.ROLES].map(load))
  for (const [n, m] of Object.entries({ AG, CARD, EF, CC, QRC, SW, EXC, ROLES })) if (m.__err) console.log(`  (load ${n}: ${m.__err})`)

  // ── fixtures ────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const NOW = new Date("2026-03-04T12:00:00Z")
  const ORDER: string[] = EXC.EXCEPTION_CATEGORY_ORDER ?? []
  const LABEL = (k: string) => EXC.EXCEPTION_CATEGORIES?.[k]?.label ?? k
  const activity = { status: "counted", total: 7, windowStart: "2026-03-03T12:00:00Z", windowEnd: "2026-03-04T12:00:00Z", windowSource: "default_24h", denominator: "governed actions", buckets: [], unbucketed: 0, blindSpots: [] }
  const exception = (over: Record<string, unknown> = {}) => ({ rank: 1, key: "human_intervention:sla_breached", category: "human_intervention", severity: "high", title: "2 approvals past their response target", why: "Two drafts have waited more than a day.", count: 2, exposureCents: null, oldestAt: "2026-03-02T12:00:00Z", managers: ["campaign_orchestrator"], evidence: { table: "agent_actions", filter: "x", count: 2, via: "x", ids: ["a1", "a2"] }, door: { label: "Decide now", href: "/dashboard/admin/command-center#approval-queue" }, ...over })
  const categories = (published: number, withheld: number) => ORDER.slice(0, published + withheld).map((k, i) => ({ key: k, label: LABEL(k), reader: "", status: i < published ? "published" : "withheld", count: 0, reason: i < published ? null : "covers the whole brokerage" }))
  const view = (over: Record<string, unknown> = {}) => ({ headline: "", scope: "brokerage", activity, exceptions: [exception()], categories: categories(ORDER.length, 0), handledAutomatically: { total: 7, buckets: [], unbucketed: 0 }, ...over })
  const Panel = fn(EF, "ExceptionsFirstPanel")
  const panel = (p: Record<string, unknown>) => (Panel ? render(h(Panel, { view: view(), shape: "brokerage", scopeLabel: "Whole brokerage", now: NOW, ...p })) : "")

  const act = (over: Record<string, unknown>) => ({ id: "x", brokerageId: "b-fake", status: "proposed", queue: "social", actionType: "publish_social_post", managerKey: "campaign_orchestrator", managerLabel: "Campaign Orchestrator", proposedAt: "2026-03-03T06:00:00Z", ageHours: 30, slaLevel: "breached", rationale: "The open house is Sunday.", actionInput: {}, compliance: { status: "clear", findings: [] }, managedAgentSessionId: null, ...over })
  const LONG_URL = "https://larkhaven.example/homes/spring-open-house-weekend?utm_source=meta&utm_campaign=first-home-path"
  const AD = act({ id: "a1", queue: "ad_creative", actionType: "ad_creative", actionInput: { headline: "Your first home, step by step", primary_text: "Join the first-home path.", call_to_action: "LEARN_MORE", destination_url: LONG_URL, media_asset_url: null } })
  const NL = act({ id: "a2", queue: "newsletter", actionType: "newsletter", actionInput: { subject: "First-home path", body: "Hello." } })
  const CM = act({ id: "a3", queue: "client_message", actionType: "client_message", managerKey: "deal_coordinator", managerLabel: "Deal Coordinator", actionInput: { audience: "seller", channel: "email", subject: "Inspection", body: "Hi." } })
  const railFor = fn(EF, "decisionRailFor"), Rail = fn(CC, "DecisionRail"), Provider = fn(CC, "DecisionQueueProvider")
  // PIN MOVED (wave 159 round QZ pass 11, lane YL): the rail draws the who-decides sentence page.tsx asks the kernel for
  // (authority.deciders — lib/kernel/approval-authority.ts commandCenterDecidersSentence, over the queues that wait on someone
  // else); the client types none. `deciders` hands the rail that sentence, as page.tsx does.
  const railHtml = (userType: string, actions: any[], deciders: string | null = null) => {
    if (!railFor || !Rail || !Provider) return ""
    const r = railFor({ actions, userType, isPlatform: false })
    return render(h(Provider, { initial: r.actions, live: r.authority.mode === "decide" }, h(Rail, { authority: { ...r.authority, deciders }, heldSendTotals: null, autoHandled: null })))
  }

  const Client = fn(CC, "CommandCenterClient")
  const plan = { headline: "One move needs you this week.", totalKnownImpactCents: 0, moves: [], oneAsk: null }
  const boardData = (over: Record<string, unknown> = {}) => ({
    summary: { activeSessions: 1, idleSessions: 1, erroredSessions: 0, pendingApprovals: 2, breachedApprovals: 2, totalSessions: 2 },
    managerBreakdown: [{ key: "campaign_orchestrator", label: "Campaign Orchestrator", count: 2, breached: 2 }],
    sessions: [{ id: "s1", agentKind: "campaign_orchestrator", status: "running" }, { id: "s2", agentKind: "not_a_manager", status: "idle" }],
    pendingActions: [], clientDecisions: [], dialBatches: [], managerTalk: [], managerActivity: [], weeklyPnl: [], cronOwners: [],
    standup: [{ manager: "campaign_orchestrator", label: "Campaign Orchestrator", activity_24h: 4, needs_human: 2, reaped_24h: 0, headline: "Two campaigns are drafted." }],
    weeklyExecPlan: plan, exceptionsFirst: null, deliverables: null, roiLedger: null, brokerageTwin: null, economicGraph: null, retentionBoard: null, retentionOutcomes: null,
    skillBoard: null, revenueShareBoard: null, curriculumBoard: null, decisionVelocity: null, heldSendTotals: null, allocationBoard: null,
    ...over,
  })
  const board = (live: boolean | null, extra: Record<string, unknown> = {}) => {
    if (!Client) return ""
    const el = h(Client, { data: boardData(), scope: "brokerage", scopeLabel: "Coastline Collective team", handled: { count: 7, when: "in the last 24 hours" }, ...extra })
    return live === null || !Provider ? render(el) : render(h(Provider, { initial: [], live }, el))
  }

  // ═══ U1 — what "held" counts ═══════════════════════════════════════════════════════════════════════════════════════════
  section("U1 · correctness: the held count says it counts AUTOMATIC sends the accuracy check held back, and says so when uncounted")
  {
    const sum = fn(AG, "summarizeAutonomyAccuracy")
    const v = [{ domain: "x", state: "supervised" }] as any[]
    const counted = sum ? sum(v, { windowDays: 30, totalHolds: 0, rows: [] }) : null
    const unread = sum ? sum(v, null) : null
    check("U1 NEGATIVE (red at base) — the summary says whether the hold ledger was READ: heldCounted true for a rollup (even of 0), false for null — the 0 a null rollup carries is never the only signal",
      !!counted && !!unread && counted.heldCounted === true && unread.heldCounted === false, { counted, unread })
    check("U1 POSITIVE the pinned contract holds (autonomy-accuracy-glance): a null rollup still carries held 0 and the default 30-day window",
      !!unread && unread.held === 0 && unread.holdWindowDays === 30)
    const Card = fn(CARD, "AutonomyAccuracyCard")
    const cardText = (s: Record<string, unknown>) => (Card ? visible(render(h(Card, { summary: { earned: 0, supervised: 1, gathering: 0, held: 0, heldCounted: true, holdWindowDays: 30, hasSignal: true, ...s } }))) : "")
    const OLD = /\bsends? held for review\b/
    check("U1 POSITIVE CONTROL the finder recognises the old words in a specimen (\"0 sends held for review in the last 30 days\")", OLD.test("0 sends held for review in the last 30 days"))
    const zero = cardText({}), one = cardText({ held: 1 }), learning = cardText({ hasSignal: false, held: 3 })
    check("U1 NEGATIVE (red at base) — the card names what it counts: \"0 automatic sends held back by the accuracy check in the last 30 days\" (and \"1 automatic send\"), never \"held for review\" beside drafts held for review",
      /\b0 automatic sends held back by the accuracy check in the last 30 days\b/.test(zero) && /\b1 automatic send held back by the accuracy check\b/.test(one) && /\b3 automatic sends held back by the accuracy check\b/.test(learning) && ![zero, one, learning].some((t) => OLD.test(t)), [zero.slice(-140), learning.slice(-140)])
    const blind = cardText({ heldCounted: false }), blindLearning = cardText({ heldCounted: false, hasSignal: false })
    check("U1 NEGATIVE (red at base) — an unreadable ledger reads \"could not be counted\" in both branches; no \"0 automatic sends\" and no bare 0 beside it (fail closed)",
      /could not be counted/.test(blind) && /could not be counted/.test(blindLearning) && !/\b0 automatic sends?\b/.test(blind + blindLearning) && !/\b0 sends?\b/.test(blind + blindLearning), [blind.slice(-160), blindLearning.slice(-160)])
    check("U1 POSITIVE the card renders (the fixture is live)", /Autonomy is earned/.test(zero) && !/^THREW/.test(zero), zero.slice(0, 200) || absent("AutonomyAccuracyCard"))
  }

  // ═══ U2 — the tile row ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("U2 · task: the five summary tiles are gone; each number is still stated once, nearer its subject")
  {
    const html = board(true), text = visible(html)
    const TILE = /\b\d+ (?:Running now|Errored|Pending approvals|SLA breached|Managers? on duty)\b|\b(?:Running now|SLA breached)\b/
    check("U2 POSITIVE CONTROL the tile finder recognises the old row in a specimen (\"2 SLA breached\", \"1 Running now\")", TILE.test("2 Managers on duty 1 Running now 2 SLA breached"))
    // PIN MOVED (wave 159 round QZ pass 9b, lane WF): the board's heading is "Your AI managers" (one closed disclosure); the
    // positive control is unchanged — the board renders.
    check("U2 POSITIVE the board renders (the fixture is live)", /Your AI managers/.test(text) && !/^THREW/.test(html), text.slice(0, 200) || absent("CommandCenterClient"))
    check("U2 NEGATIVE (red at base) — no summary tile restates the roster, the sessions or the approvals: no \"Running now\", \"Errored\", \"Pending approvals\", \"SLA breached\" tile",
      !TILE.test(text.replace(/Managers on duty Campaign Orchestrator/g, "")) && !/<Stat\b/.test(tokens(P.CC)) && !/\bfunction Stat\(/.test(tokens(P.CC)), text.slice(0, 600))
    const duty = [...html.matchAll(/data-on-duty="([^"]+)"/g)].map((m) => m[1])
    // PIN MOVED (wave 159 round QZ pass 9, lane WC): the on-duty card says "N overdue", the rail's own word for slaLevel "breached"
    // (the review: "breached" is jargon). Same roster, same counts, each once.
    check("U2 POSITIVE the survivors still carry each number once: the on-duty section lists both managers (2 pending, 2 overdue, 1 running · 1 idle) — the roster the tiles counted",
      duty.length === 2 && /Campaign Orchestrator 2 pending 2 overdue 1 running/.test(text) && /Other AI sessions 0 pending 1 idle/.test(text), { duty, text: text.slice(0, 400) })
  }

  // ═══ U3 — the standup's summary ════════════════════════════════════════════════════════════════════════════════════════
  section("U3 · task / correctness: the standup names itself, not a second count or a second roster; a review seat's standup never says \"need you\"")
  {
    const summaries = (html: string) => [...html.matchAll(/<summary[^>]*>([\s\S]*?)<\/summary>/g)].map((m) => visible(m[1]))
    const RESTATE = /^Handled automatically\b|\bmanagers? reporting\b/
    check("U3 POSITIVE CONTROL the finder recognises the old summary (\"Handled automatically — 7 actions in the last 24 hours · 1 manager reporting\")",
      summaries("<summary>Handled automatically — 7 actions in the last 24 hours · 1 manager reporting</summary>").some((t) => RESTATE.test(t)))
    const owner = board(true), lead = board(false)
    const s = summaries(owner)
    check("U3 NEGATIVE (red at base) — the board's standup summary is \"Manager standup — what each manager's area shows today\": no count, no \"N managers reporting\" beside the on-duty roster",
      s.some((t) => /^Manager standup what each manager's area shows today$/.test(t)) && !s.some((t) => RESTATE.test(t)), s)
    check("U3 POSITIVE the count is still stated once, in the standup's own line, as the SAME count the top reads (\"7 actions recorded in the last 24 hours\")",
      /that manager's share of the 7 actions recorded in the last 24 hours, the same count the top of the page reads/.test(visible(owner)))
    check("U3 NEGATIVE (red at base) — no aggregate \"N items need you\" beside the standup (the rail's figure is that count)", !/\b\d+ items? needs? you\b/.test(visible(owner)), visible(owner).slice(0, 500))
    const vl = visible(lead), vo = visible(owner)
    check("U3 NEGATIVE (red at base) — a review seat (the rail is not its to decide) reads \"2 waiting\" on the standup card, never \"2 need you\", and gets no \"Review …\" jump to a card its rail does not hold",
      /Campaign Orchestrator \d+ recorded actions? 2 waiting/.test(vl) && !/\bneed you\b/.test(vl) && !/Review Campaign Orchestrator's/.test(vl), vl.slice(0, 600))
    check("U3 POSITIVE CONTROL a deciding seat (the owner) still reads \"2 need you\" and the \"Review Campaign Orchestrator's 2 items\" jump", /2 need you/.test(vo) && /Review Campaign Orchestrator's 2 items/.test(vo), vo.slice(0, 600))
  }

  // ═══ U4 — money at risk ════════════════════════════════════════════════════════════════════════════════════════════════
  section("U4 · substance: money at risk is a figure or it is not a tile; its sentence stays, once, as a footnote")
  {
    const tiles = (html: string) => (/<ul[^>]*aria-label="At a glance"[^>]*>([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? "").split("<li").length - 1
    // PIN MOVED (wave 159 round QZ pass 9k, lane WK2 — test:wave159-wk K20; the review, office broker: one item restated as the hero
    // and "Needs you 1"): one ranked item that is the viewer's draws no "Needs you" tile beside the hero, so the tile counts below are
    // read on a view of TWO items (the rule held: a dollar figure is a tile or it is not, and the sentence says it once).
    const second = exception({ rank: 2, key: "transaction_at_risk:stalled", category: "transaction_at_risk", title: "1 stalled deal", count: 1, evidence: { table: "transactions", filter: "x", count: 1, via: "x", ids: ["t1"] } })
    const none = panel({ view: view({ exceptions: [exception(), second] }) }), withMoney = panel({ view: view({ exceptions: [exception({ exposureCents: 1_250_000 }), second] }) }), unranked = panel({ view: null })
    const vn = visible(none), vm = visible(withMoney), vu = visible(unranked)
    check("U4 POSITIVE CONTROL the finder recognises the old filler in a specimen (\"Money at risk Not measured\")", /Money at risk Not measured/.test("Money at risk Not measured No item here carries a dollar figure"))
    // PIN MOVED (wave 159 round QZ pass 8, lane VE — test:wave159-ve VE2): the footnote names the list it read ("no item that needs
    // a person"), because "no ranked item" sat a screen above the AI Executive Standup's "~$X of ranked impact in play" — a different
    // measure (the weekly plan's). The rule held here is unchanged: three tiles, no filler, the sentence said once.
    check("U4 NEGATIVE (red at base) — no ranked item carries a dollar figure: three tiles, no \"Money at risk Not measured\" tile and no hero cell, and the footnote says it once",
      tiles(none) === 3 && !/Money at risk Not measured/.test(vn) && !/Not measured/.test(vn) && (vn.match(/Money at risk/g) ?? []).length === 1 && /Money at risk is not shown: no item that needs a person carries a dollar figure\./.test(vn), { tiles: tiles(none), text: vn.slice(0, 700) })
    check("U4 POSITIVE a dollar figure is still shown where it exists — the glance tile ($12,500 across 1 item) and the hero cell — four tiles, no footnote",
      tiles(withMoney) === 4 && /Money at risk \$12,500 Across 1 item that carries a dollar figure/.test(vm) && (vm.match(/\$12,500/g) ?? []).length === 2 && !/Money at risk is not shown/.test(vm), vm.slice(0, 700))
    check("U4 NEGATIVE (red at base) — fail closed: a view that could not be ranked still draws the tile, reading \"Unknown\" (the base read \"Not measured\", as if nothing were at risk) — never a quiet absence", /Money at risk Unknown/.test(vu), vu.slice(0, 400))
    const glance = tagWith(none, /aria-label="At a glance"/)
    // PIN MOVED (wave 159 round QZ pass 9i, lane WK — test:wave159-wk K9; the review, owner at 1280: the three stats stood two over
    // one beside the rail, whose column is narrower than @2xl). The rule held here is unchanged — three tiles make ONE row once the
    // column can hold them, and the odd last tile spans its row at two to a row — and that row now starts at @lg (32rem), the width
    // three tiles fit in; four tiles keep @2xl.
    check("U4 NEGATIVE (red at base) — three tiles lay out as one row once their column holds three (a container query, grid-cols-3) and the odd last one spans its row at two to a row — never a blank cell",
      /(?:^|\s)@(?:lg|xl|2xl):grid-cols-3(?=\s|$)/.test(classOf(glance)) && hasClass(classOf(glance), "[&>*:last-child:nth-child(odd)]:col-span-2"), classOf(glance))
  }

  // ═══ U5 — the ad's landing address ═════════════════════════════════════════════════════════════════════════════════════
  section("U5 · responsive: the ad's landing address wraps instead of being cut")
  {
    const html = railHtml("broker_owner", [AD])
    const link = tagWith(html, new RegExp(`href="${LONG_URL.replace(/[.?&]/g, (c) => `\\${c}`).replace(/&/g, "&amp;")}"`)) || tagWith(html, /href="https:\/\/larkhaven\.example\/homes/)
    const cls = classOf(link)
    const CUT = (c: string) => hasClass(c, "truncate") || /\bmax-w-/.test(c)
    check("U5 POSITIVE CONTROL the finder recognises the old cut in a specimen (class \"truncate max-w-xs\")", CUT("text-blue-600 hover:underline truncate max-w-xs"))
    check("U5 POSITIVE the ad card renders its landing address (the fixture is live)", !!link && /Your first home, step by step/.test(visible(html)), visible(html).slice(0, 300) || absent("DecisionRail"))
    check("U5 NEGATIVE (red at base) — the address breaks anywhere (break-all, min-w-0), is never truncated or width-capped, and its row wraps",
      hasClass(cls, "break-all") && hasClass(cls, "min-w-0") && !CUT(cls) && /class="flex flex-wrap items-center gap-2 text-xs"/.test(html), cls)
  }

  // ═══ U6 — "every area" ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("U6 · correctness: the ranked list says \"every area\" only when every area was checked")
  {
    // PIN MOVED (wave 159 round QZ pass 8, lane VE — test:wave159-ve VE3): a list of ONE item that is the viewer's own is no longer
    // drawn (it only repeated the hero above it), so the subtitle is judged on a list of two — the rule ("every area" only when every
    // area was checked) is unchanged.
    const two = [exception(), exception({ rank: 2, key: "human_intervention:decisions:high", title: "1 client decision past due", count: 1, evidence: { table: "tasks", filter: "x", count: 1, via: "x", ids: ["t1"] } })]
    const team = panel({ shape: "team", scopeLabel: "Coastline Collective team", view: view({ scope: "team", categories: categories(2, 3), exceptions: two }) })
    const all = panel({ view: view({ exceptions: two }) })
    const sub = (html: string) => visible((/<p[^>]*data-ranked-over=""[^>]*>([\s\S]*?)<\/p>/.exec(html) ?? /<p[^>]*>(Ranked by urgency[,\s][^<]*)<\/p>/.exec(html))?.[1] ?? "")
    check("U6 POSITIVE CONTROL with every area checked the subtitle is unchanged (\"Ranked by urgency, every area\")", sub(all) === "Ranked by urgency, every area", sub(all))
    // PIN MOVED (wave 159 round QZ pass 9, lane WC — the review, team lead: three "… is not shown in this view" lines): two or more
    // withheld areas read as ONE sentence that names each. The rule is unchanged — the 3 not checked ARE listed below, by name.
    const notShown = visible((/<ul[^>]*aria-label="Areas not checked"[^>]*>([\s\S]*?)<\/ul>/.exec(team) ?? ["", ""])[1])
    check("U6 NEGATIVE (red at base) — the team lead's list, 2 areas checked and 3 not: \"Ranked by urgency across the 2 areas checked for your team — 3 not checked, listed below\", and the 3 ARE listed below",
      sub(team) === "Ranked by urgency across the 2 areas checked for your team — 3 not checked, listed below" && /^3 areas are not shown in this view/.test(notShown) && ORDER.slice(2, 5).every((k) => notShown.includes(LABEL(k))), [sub(team), notShown])
  }

  // ═══ U7 — the eyebrow ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("U7 · identity: on a phone the tenant takes its own line and no dot dangles; from sm one line joined by the dot")
  {
    const html = panel({ tenantName: "Larkhaven Realty Group" })
    const eyebrow = (/<p[^>]*>(?:(?!<\/p>)[\s\S])*?Command Center(?:(?!<\/p>)[\s\S])*?<\/p>/.exec(html) ?? [""])[0]
    const dot = tagWith(eyebrow, /aria-hidden="true"[^>]*>·|data-eyebrow-separator/) || (/<span[^>]*>·<\/span>/.exec(eyebrow)?.[0] ?? "")
    const tenant = tagWith(eyebrow, /data-tenant-name/)
    const DANGLES = (dotCls: string, tenantCls: string) => !(hasClass(dotCls, "hidden") && hasClass(dotCls, "sm:inline") && hasClass(tenantCls, "basis-full") && hasClass(tenantCls, "sm:basis-auto"))
    check("U7 POSITIVE CONTROL the finder flags the old eyebrow (a dot drawn at every width, a tenant that flows after it)", DANGLES("", "normal-case tracking-normal"))
    check("U7 NEGATIVE (red at base) — the dot is drawn from sm only, the tenant takes the full line below sm, and \"Command Center\" never splits",
      !!tenant && /Larkhaven Realty Group/.test(eyebrow) && !DANGLES(classOf(dot), classOf(tenant)) && /<span class="whitespace-nowrap">Command Center<\/span>/.test(eyebrow), { dot, tenant })
    check("U7 POSITIVE with no tenant name there is no dot and no tenant span", !/data-tenant-name|·/.test((/<p[^>]*>(?:(?!<\/p>)[\s\S])*?Command Center(?:(?!<\/p>)[\s\S])*?<\/p>/.exec(panel({})) ?? [""])[0]))
  }

  // ═══ U8 — the overdue chip ═════════════════════════════════════════════════════════════════════════════════════════════
  section("U8 · task: a review seat's lateness rides, neutral, on \"Waiting on someone else\"; a deciding seat keeps its red chip")
  {
    const chips = (html: string) => [...((/<ul[^>]*aria-label="Decision status"[^>]*>([\s\S]*?)<\/ul>/.exec(html) ?? ["", ""])[1]).matchAll(/<li[^>]*>[\s\S]*?<\/li>/g)].map((m) => ({ cls: classOf(m[0]), text: visible(m[0]) }))
    // PIN MOVED (wave 159 round QZ pass 9k, lane WK2 — test:wave159-wk K20; the review, office broker: "Waiting on you: 1" and
    // "Overdue: 1" under "Decisions for you 1"; owner: "merge the two chips into one ('2 overdue')"). A deciding seat with ONE card
    // draws no chip (its figure and the card's status say it); its red chip is read over two overdue cards, as "2 overdue".
    const AD2 = { ...AD, id: "a1b" }
    const lead = chips(railHtml("team_lead", [AD])), owner = chips(railHtml("broker_owner", [AD, AD2]))
    check("U8 POSITIVE CONTROL the deciding seat (the owner, two overdue cards) keeps its red chip (\"2 overdue\") — the finder sees the chip it judges",
      owner.some((c) => c.text === "2 overdue" && hasClass(c.cls, "bg-destructive")), owner)
    check("U8 NEGATIVE (red at base) — the team lead reads \"Waiting on you: 0\" and \"Waiting on someone else: 1 · 1 overdue\", both neutral; no separate \"Overdue: 1\" chip and nothing red",
      lead.length === 2 && lead[0].text === "Waiting on you: 0" && lead[1].text === "Waiting on someone else: 1 · 1 overdue" && !lead.some((c) => /^Overdue:/.test(c.text) || hasClass(c.cls, "bg-destructive")), lead)
  }

  // ═══ U9 — one label for the team page ══════════════════════════════════════════════════════════════════════════════════
  section("U9 · task: the team page has ONE label on this screen — the hero's secondary link and the card's link")
  {
    const label = fn(QRC, "teamDoorLabel")
    check("U9 NEGATIVE (absent at base) — one label for the team door: teamDoorLabel(\"team\") is \"Open your team\", (\"office\") \"Open your agents\"",
      !!label && label("team") === "Open your team" && label("office") === "Open your agents", absent("teamDoorLabel"))
    const Agents = fn(QRC, "YourAgentsCard")
    const card = Agents ? render(h(Agents, { pulse: [{ agentId: "ag1", name: "Dana Reyes", score: 6, reasons: ["no contact logged in 9 days"] }], refused: false, unit: "team", coachHref: "/dashboard/coaching/sessions", teamHref: "/dashboard/team" })) : ""
    const cardLink = visible(/<a href="\/dashboard\/team"[^>]*>([\s\S]*?)<\/a>/.exec(card)?.[1] ?? "")
    check("U9 POSITIVE the card's team link reads that label (\"Open your team\")", cardLink === "Open your team", cardLink || card.slice(0, 200))
    const page = tokens(P.PAGE), pageCode = code(P.PAGE)
    const wired = (src: string) => /href:\s*teamHref \?\? "#your-agents"/.test(src) && /label:\s*teamHref \? teamDoorLabel\(agentPulse\?\.unit \?\? "team"\) : "See your agents"/.test(src)
    check("U9 POSITIVE CONTROL the wiring scan fails the base hero (href \"#your-agents\", label \"See your agents\" for every seat)",
      !wired(`{ title: \`check in\`, href: "#your-agents", label: "See your agents", action: null }`))
    check("U9 NEGATIVE (red at base) — page.tsx gives the hero's secondary link the card's own destination and label (teamHref, teamDoorLabel), \"See your agents\" only when no team page is in the seat's menu",
      wired(pageCode) && /\bteamDoorLabel\b/.test(page), /heroSuggestion[\s\S]{0,700}/.exec(pageCode)?.[0]?.slice(0, 700))
    const hero = panel({ shape: "team", notYours: ["human_intervention:sla_breached"], suggestion: { title: "check in with Dana Reyes", why: "No contact logged in 9 days.", href: "/dashboard/team", label: label ? label("team") : "See your agents", action: { href: "/dashboard/coaching/sessions", label: "Plan a coaching session" } } })
    const heroLink = visible(/<article[^>]*data-hero="others-decide"[\s\S]*?<a href="\/dashboard\/team"[^>]*>([\s\S]*?)<\/a>/.exec(hero)?.[1] ?? "")
    check("U9 NEGATIVE (red at base) — rendered, the hero's link to the team page and the card's say the same words", !!heroLink && heroLink === cardLink, { heroLink, cardLink })
  }

  // ═══ U10 — chip, cards, gutter, heroes ═════════════════════════════════════════════════════════════════════════════════
  section("U10 · identity: a chip the width of its words, cards that share the row, the panel's gutter, heroes that fill their card")
  {
    const Switch = fn(SW, "ScopeSwitcher")
    const chip = Switch ? render(h(Switch, { label: "Coastline Collective team", canSwitch: false, options: [], current: "all" })) : ""
    const chipTag = tagWith(chip, /rounded-full/)
    check("U10 POSITIVE CONTROL the finder flags the base chip (inline-flex with no alignment of its own stretches across a flex column)", !hasClass("inline-flex max-w-full items-center rounded-full border px-3 py-1", "self-start"))
    check("U10 NEGATIVE (red at base) — the static scope chip sets its own alignment (self-start), so a column header cannot stretch it; its words are kept",
      hasClass(classOf(chipTag), "self-start") && visible(chip) === "Coastline Collective team", classOf(chipTag) || chip.slice(0, 200))
    const html = board(true)
    const cards = [...html.matchAll(/<[a-z]+\b[^>]*data-on-duty="[^"]+"[^>]*>/g)].map((m) => classOf(m[0]))
    const TOWER = (c: string) => hasClass(c, "flex-col") || !/\bflex-\[1_1_/.test(c)
    check("U10 POSITIVE CONTROL the finder flags the base on-duty card (the Card default column, a fixed width)", TOWER("bg-card text-card-foreground flex flex-col gap-6 rounded-xl border py-6 shadow-sm px-3 py-2 flex flex-wrap items-center gap-2"))
    check("U10 NEGATIVE (red at base) — each on-duty card is a row that grows to share the line (flex-row, flex-[1_1_16rem]) in the panel's tokens (rounded-panel, shadow-panel)",
      cards.length === 2 && cards.every((c) => !TOWER(c) && hasClass(c, "flex-row") && hasClass(c, "rounded-panel") && hasClass(c, "shadow-panel")), cards)
    const root = classOf(tagWith(html, /data-board=""/) || (/^<div[^>]*>/.exec(html)?.[0] ?? ""))
    check("U10 NEGATIVE (red at base) — the board sits on the panel's gutter (mx-4, sm:mx-6) at the page's full width: no p-6 gutter of its own, no max-w-6xl",
      hasClass(root, "mx-4") && hasClass(root, "sm:mx-6") && !hasClass(root, "p-6") && !hasClass(root, "max-w-6xl"), root)
    const page = code(P.PAGE)
    const bareGutter = (src: string) => [...src.matchAll(/className=(?:"([^"]*)"|\{"([^"]*)")/g)].map((m) => m[1] ?? m[2] ?? "").filter((c) => /(^|\s)mx-6(\s|$)/.test(c))
    // Every page-level wrapper: a className that sets a horizontal margin and the card spacing (mt-4) — a bare one included.
    const pageWrappers = (src: string) => [...src.matchAll(/className=(?:"([^"]*)"|\{"([^"]*)")/g)].map((m) => m[1] ?? m[2] ?? "").filter((c) => /(^|\s)(?:sm:)?mx-\d/.test(c) && /(^|\s)mt-4(\s|$)/.test(c))
    check("U10 POSITIVE CONTROL the wrapper scan sees a page wrapper that is off the gutter (\"mx-6 mt-4\", \"mx-4 mt-4\")", pageWrappers(`<div className="mx-6 mt-4"><div className="mx-4 mt-4">`).filter((c) => !(/(^|\s)mx-4(\s|$)/.test(c) && /(^|\s)sm:mx-6(\s|$)/.test(c))).length === 2)
    check("U10 POSITIVE CONTROL the gutter scan flags a bare phone gutter (\"mx-6 mt-4\")", bareGutter(`<div className="mx-6 mt-4">`).length === 1)
    check("U10 NEGATIVE (red at base) — every card on page.tsx sits on the panel's gutter: no bare mx-6 at phone width (the halt banner, the trust meter, the Deal Play line, the offices strip)",
      // PIN MOVED (wave 159 round QZ pass 9, lane WC): "Who may decide" moved into the panel's cards beside the rail (on the panel's
      // own gutter) and the "Offices in this view" box into the masthead, so two page-level wrappers are gone. The rule is the
      // same — no bare mx-6, and every page-level card wrapper (each `mx-… mt-4` div, section or details) is on mx-4 / sm:mx-6 —
      // now derived from the wrappers themselves rather than a fixed count, with at least the five that remain.
      bareGutter(page).length === 0 && pageWrappers(page).length >= 5 && pageWrappers(page).every((c) => /(^|\s)mx-4(\s|$)/.test(c) && /(^|\s)sm:mx-6(\s|$)/.test(c)), { bare: bareGutter(page), wrappers: pageWrappers(page) })
    const lead = panel({ shape: "team", notYours: ["human_intervention:sla_breached"], suggestion: { title: "check in with Dana Reyes", why: "No contact logged in 9 days.", href: "#your-agents", label: "See your agents", action: null } })
    const art = tagWith(lead, /data-hero="others-decide"/)
    const grid = (/<article[^>]*data-hero="others-decide"[^>]*>\s*(<div[^>]*>)/.exec(lead) ?? ["", ""])[1]
    const SIXTY = (artCls: string, gridCls: string) => !(hasClass(artCls, "@container") && /@3xl:grid-cols-\[/.test(gridCls))
    check("U10 POSITIVE CONTROL the finder flags the base hero (no container, one max-w-2xl column)", SIXTY("relative isolate overflow-hidden rounded-panel border", ""))
    check("U10 NEGATIVE (red at base) — the others-decide hero is a container with two columns from @3xl, the waiting line in the second",
      !SIXTY(classOf(art), classOf(grid)) && /@3xl:border-l/.test(classOf(tagWith(lead, /data-waiting-on-others/))), { art: classOf(art), grid: classOf(grid) })
    const setupHtml = panel({ view: view({ exceptions: [] }), setup: { done: 3, total: 15, next: { title: "Add the markets you work", why: "New leads are blocked.", href: "/dashboard/settings/markets", label: "Open lead markets" } } })
    const sArt = tagWith(setupHtml, /data-hero="setup"/)
    const sGrid = (/<article[^>]*data-hero="setup"[^>]*>\s*(<div[^>]*>)/.exec(setupHtml) ?? ["", ""])[1]
    check("U10 NEGATIVE (red at base) — the empty tenant's setup hero (checked in code: the owner's --empty shots were lost) is the same two-column container, and still leads with \"Finish setup — 3 of 15 done\"",
      !SIXTY(classOf(sArt), classOf(sGrid)) && /Finish setup — 3 of 15 done/.test(visible(setupHtml)) && /Open lead markets/.test(visible(setupHtml)), { art: classOf(sArt), grid: classOf(sGrid) })
    const v = visible(setupHtml)
    check("U10 NEGATIVE (red at base) — the empty tenant's glance holds no filler: three tiles, no \"Money at risk Not measured\" and no footnote (nothing is ranked)",
      !/Money at risk/.test(v) && /Needs you 0/.test(v) && /Oldest waiting Nothing waiting/.test(v), v.slice(0, 500))
  }

  // ═══ U11 — who decides, and in what order ══════════════════════════════════════════════════════════════════════════════
  section("U11 · the Unresolved note: the page names the Command Center door's roster exactly, and says no order is set")
  {
    // PIN MOVED (wave 159 round QZ pass 11, lane YL — the integrator's ruling: the deciders sentence "is written from the code's role
    // sets, never typed"). The sentence is the kernel's (commandCenterDecidersSentence), in the decision vocabulary (DECISION_SEAT_WORDS:
    // "an owner", where the typed copy said "the brokerage owner"), one clause per kind of item waiting: the Command Center door's
    // roster for the items THAT door decides, the reach rule's seats for a marketing piece (an ad, a newsletter — OI-P7-3 moved those
    // off the roster). So the team lead's rail holds a social post beside the ad and the newsletter, and the roster clause is judged.
    // The rule held is unchanged: the clause names exactly the door's roster.
    const SEAT_WORDS: Record<string, string> = { admin: "an admin", broker: "a broker", broker_owner: "an owner" }
    const roster: Set<string> | null = ROLES.AGENT_ACTION_APPROVER_USER_TYPES instanceof Set ? ROLES.AGENT_ACTION_APPROVER_USER_TYPES : null
    /** The sentence names every seat the door admits, in words, and the door admits no seat this guard has no words for. */
    const namesRoster = (sentence: string, seats: ReadonlySet<string>) => [...seats].every((s) => !!SEAT_WORDS[s] && sentence.includes(SEAT_WORDS[s]))
    const SOCIAL = act({ id: "a4" })
    const AUTH = await load("lib/kernel/approval-authority.ts")
    const leadWaits: string[] = railFor ? (railFor({ actions: [AD, NL, SOCIAL], userType: "team_lead", isPlatform: false }).authority?.waitingOnQueues ?? []) : []
    const leadDeciders = fn(AUTH, "commandCenterDecidersSentence") && leadWaits.length ? String(await AUTH.commandCenterDecidersSentence(leadWaits)) : null
    const lead = visible(railHtml("team_lead", [AD, NL, SOCIAL], leadDeciders))
    const sentence = /In the Command Center [^.]*\./.exec(lead)?.[0] ?? /A broker[^.]*\./.exec(lead)?.[0] ?? ""
    check("U11 POSITIVE CONTROL the roster check fails a roster with a seat the sentence does not name (team_lead added)", !!roster && !namesRoster(sentence || "In the Command Center a broker, the brokerage owner or an admin decides these.", new Set([...(roster ?? []), "team_lead"])))
    check("U11 NEGATIVE (red at base) — the team lead's rail names exactly the Command Center door's roster (AGENT_ACTION_APPROVER_USER_TYPES: a broker, the brokerage owner, an admin) — the base sentence left out the admin",
      !!roster && namesRoster(sentence, roster) && !/team lead|compliance officer|broker admin/i.test(sentence), { sentence, roster: roster ? [...roster] : null })
    const ORDER_LINE = /No order is set between approvers: a newsletter, blog post, podcast episode or ad can also be decided on the Approvals page by those who oversee the agent's work — the agent, their team lead, an admin over their office or a compliance officer, as that page allows — and the first decision settles it\./
    const ownerMarketing = railHtml("broker_owner", [AD, NL]), ownerClient = railHtml("broker_owner", [CM])
    check("U11 NEGATIVE (red at base) — both pages say the order the code enforces (none) and name the other door: the owner's rail holding an ad and a newsletter, and the team lead's rail",
      ORDER_LINE.test(visible(ownerMarketing)) && ORDER_LINE.test(lead) && /<a href="\/approvals"[^>]*>Approvals page<\/a>/.test(ownerMarketing), [visible(ownerMarketing).slice(0, 400), lead.slice(0, 400)])
    check("U11 POSITIVE CONTROL the owner's rail holding only a client message (a queue the Approvals page does not list) does not carry the line",
      !/No order is set between approvers/.test(visible(ownerClient)) && /Decisions for you/.test(visible(ownerClient)), visible(ownerClient).slice(0, 300))
    // The code facts the two sentences rest on (stripped source, each with a mutated-copy control).
    const door = tokens("app/actions/command-center.ts"), doorCode = code("app/actions/command-center.ts")
    /** approveAgentAction's own body: from its signature to the next top-level export. */
    const approveBody = (src: string) => /export async function approveAgentAction\([\s\S]*?(?=\nexport )/.exec(src)?.[0] ?? ""
    const gated = (src: string) => /async function requireApprover\(\)[\s\S]*?AGENT_ACTION_APPROVER_USER_TYPES\.has\(role\)/.test(src) && /clientMessageDecision\([\s\S]*?const actor = await requireApprover\(\)[\s\S]*?approveContentSource\(/.test(approveBody(src))
    const skipped = doorCode.replace(approveBody(doorCode), approveBody(doorCode).replace("const actor = await requireApprover()", "const actor = {} as any"))
    check("U11 POSITIVE CONTROL the door scan fails a copy whose approve path skips requireApprover", approveBody(doorCode).length > 0 && skipped !== doorCode && !gated(skipped))
    // PIN MOVED (round QZ pass 11, lane YF — owner ruling OI-P7-3): a marketing PIECE (newsletter, blog, podcast, mailer, ad creative)
    // is now decided at this door by THE ONE function (contentPieceDecision → approveContentSource → decideContentPieceApproval),
    // ahead of requireApprover; every other queue keeps the roster. The rule held: the door names who it admits, by code.
    const pieceFirst = (src: string) => /clientMessageDecision\([\s\S]*?CONTENT_PIECE_QUEUES\.has\([\s\S]*?contentPieceDecision\("approve"[\s\S]*?const actor = await requireApprover\(\)/.test(approveBody(src))
    check("U11 FACT the Command Center door decides a marketing piece by the one function and every other queue only after requireApprover admits the seat by AGENT_ACTION_APPROVER_USER_TYPES (a client message alone goes to its delegated rule first)",
      gated(doorCode) && pieceFirst(doorCode) && /\bAGENT_ACTION_APPROVER_USER_TYPES\b/.test(door) && /decideContentPieceApproval\(/.test(code("lib/kernel/approval-sources.ts")))
    const agg = code("lib/kernel/approval-queue-aggregator.ts"), src2 = code("lib/kernel/approval-sources.ts")
    // PIN MOVED (round QZ pass 11, lane YF — OI-P7-3): the cascade asks viewerMayDecide for its OUTCOME, and viewerMayDecide answers the
    // four kinds by THE ONE function (decideContentPieceApproval — the same reach rule, and an ad's publish authority).
    const reach = /async function viewerMayDecide\([\s\S]*?decideContentPieceApproval\([\s\S]*?assertOverseesAgentWork\(/.test(agg) && /const may = await viewerMayDecide\(svc, prefix, targetId, ctx, outcome\)/.test(agg)
      && /case "nl":[\s\S]{0,300}marketingCascade\("newsletter"/.test(agg) && /case "bp":[\s\S]{0,600}marketingCascade\("blog"/.test(agg) && /case "pc":[\s\S]{0,500}marketingCascade\("podcast"/.test(agg) && /case "acv":[\s\S]{0,900}requirePublishApprover\(/.test(agg)
    check("U11 FACT the Approvals page decides the same four kinds by the one reach rule (viewerMayDecide → assertOverseesAgentWork), and an ad also by its publish authority (requirePublishApprover)", reach)
    // The seats the order line names are the ones the Approvals page's reach rule admits (lib/auth/agent-work-oversight.ts
    // assertOverseesAgentWork), read from stripped source: own work, the team's lead, an admin within their office grant, and the
    // compliance officer tenant-wide — "as that page allows" stands for the ad's extra publish authority (approverFor).
    const oversight = code("lib/auth/agent-work-oversight.ts")
    const admits = (src: string) => /basis: "own work"/.test(src) && /basis: "leads the agent's team"/.test(src) && /!isTeamLead && !TENANT_ADMIN_USER_TYPES\.has\(seat\)/.test(src) && /recordInScope\(gate\.scope,/.test(src) && /basis: "compliance officer — tenant-wide oversight"/.test(src)
    check("U11 POSITIVE CONTROL the reach-rule scan fails a copy that no longer admits the compliance officer", !admits(oversight.replace(/basis: "compliance officer — tenant-wide oversight"/g, 'basis: "x"')))
    check("U11 FACT the Approvals page's reach rule admits exactly the seats the order line names: the agent (own work), their team lead, an admin within their office grant, a compliance officer tenant-wide",
      admits(oversight))
    // PIN MOVED (wave 159 round QZ pass 11, lane YM): both doors read a blog post's pending state as BLOG_PENDING_PUBLISH_STATUSES — the
    // two pre-decision spellings its writers write, derived in lib/kernel/approval-pending.ts from BLOG_PENDING_PUBLISH_STATUS. Same rule.
    const PENDING = ["NEWSLETTER_PENDING_APPROVAL_STATUSES", "AD_CREATIVE_PENDING_APPROVAL_STATUSES", "BLOG_PENDING_PUBLISH_STATUSES", "PODCAST_PENDING_STATUS"]
    const oneVocabulary = (a: string, b: string) => PENDING.every((k) => new RegExp(`\\b${k}\\b`).test(a) && new RegExp(`\\b${k}\\b`).test(b))
    check("U11 POSITIVE CONTROL the vocabulary check fails a copy of one door that spells its own pending state", !oneVocabulary(agg.replace(/BLOG_PENDING_PUBLISH_STATUS/g, '"draft"'), src2))
    check("U11 FACT no order: both doors read ONE pending vocabulary (lib/kernel/approval-pending.ts) for the four kinds, so a decision at either takes the piece out of both, and neither door's gate reads the other's decision",
      oneVocabulary(agg, src2) && !/approveContentSource|approveAgentAction/.test(tokens("lib/kernel/approval-queue-aggregator.ts")) && !/cascadeApprove|viewerMayDecide/.test(door))
    const cc = tokens(P.CC)
    check("U11 NEGATIVE (red at base) — the line is drawn from ONE component on both pages (ApprovalOrderLine), keyed to the queues the Approvals page lists",
      (cc.match(/<ApprovalOrderLine\b/g) ?? []).length === 2 && /APPROVALS_PAGE_QUEUES\.has\(a\.queue\)/.test(cc))
  }

  console.log(`\n${failed === 0 ? "WAVE159_UH_PASS" : "WAVE159_UH_FAIL"} — ${passed} passed, ${failed} failed${AT_BASE ? " (BASE tree)" : ""}`)
  if (fails.length) console.log(`failed: ${fails.join(" | ")}`)
  console.log("BLIND SPOTS: no browser — layout is judged on the class tokens it rests on; page.tsx wiring is read from stripped source; the decision card's \"Confidence: Not scored\" row is unchanged (test:wave159-zc Z01 — report 159UH, OWNER).")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
