/**
 * scripts/wave159-wf-guard.ts — `npm run test:wave159-wf` (wave 159 round QZ, screen pass 9b, fix lane WF).
 *
 * The Command Center's SHAPE for the owner (incl. the empty tenant), the office broker and the team lead, from the reviewer's
 * pass-9 reading (scores-p9/score-W2.md) under addendum 9d: each fact said once where it is acted on; every block that only
 * restates it folded into ONE closed "Your AI managers" disclosure; one route to each destination; one trust card; the decisions
 * before the setup grid on a phone; and the four correctness defects decided by the code. Every NEGATIVE check is red at
 * 6725515b5 and green after; every absence check carries a positive control proving its finder still sees the defect.
 *
 *   WF1  TASK — the board's manager blocks (subtitle, compliance ledger, on-duty roster, the week's plan, each manager's standup,
 *        the managers' messages and what they finished) fold under ONE closed "Your AI managers" disclosure, its count in the
 *        summary; nothing dropped; what needs a person (a client's decision) stays outside it.
 *   WF2  TASK — one route to the rail: no "Go to Decisions for you" in the subtitle; the masthead's "Decisions for you" is drawn
 *        only when the hero does not already link to the rail.
 *   WF3  TASK — "Autonomy is earned", "Earned autonomy" and "Manager trust" are ONE card (the trust card, the other two its
 *        parts, without card chrome of their own); plain words for the grant ("it asks you first", not "proposes … on the feed")
 *        and for the week's first move for a person ("Needs you first", not "The one ask").
 *   WF4  RESPONSIVE — in reading order (a phone) the decision rail comes before the setup checklist's grid.
 *   WF5  CORRECTNESS — (a) "Oldest waiting" and the card's "Proposed N ago" say the same age for the same draft; (b) the folded
 *        setup meter does not say "each step below"; (c) a withheld agent-capacity area says what "Your agents" covers; (d) the
 *        areas not checked are said once (the list), not in the headline or the money footnote; (e) "Where it is decided" opens
 *        on the domain of what waits on the seat, and names the Approvals page only for that domain; (f) no "recorded access".
 *   WF6  SUBSTANCE — the team lead's one decision is identifiable: its kind, its name, how long ago it was proposed, overdue,
 *        and the one link to the Approvals page.
 *   WF7  IDENTITY — a review seat's own agents read in the rail's column, under the short rail.
 *   WF8  CHAIN — test:wave159-wf runs this file, and the chain runs it once, after test:wave159-vf.
 *
 * Harness: scripts/wave159-wc-guard.ts's (from scripts/wave159-uh-guard.ts) — modules load from ROOT through react-dom/server;
 * app/actions are stubs, the Supabase clients are inert, fetch is blocked. ROOT = W159WF_ROOT or the cwd (red-at-base is run in
 * this tree with its tracked edits stashed).
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159WF_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd() || process.env.W159WF_BASE === "1"
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 90)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── seams (the UH harness): modules load from ROOT; Next-only specifiers, server actions and the Supabase clients are inert ─────
const G = globalThis as any
G.__WF = { React: null as any }
const S = "globalThis.__WF"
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
const tagWith = (html: string, attr: RegExp) => [...html.matchAll(/<[a-z0-9]+\b[^>]*>/g)].map((m) => m[0]).find((t) => attr.test(t)) ?? ""
const classOf = (tag: string) => (/class="([^"]*)"/.exec(tag)?.[1] ?? "").replace(/&amp;/g, "&")
const hasClass = (cls: string, c: string) => cls.split(/\s+/).includes(c)
/** The markup of the first element whose opening tag matches `attr`, through its balanced closing tag. */
function elementWith(html: string, attr: RegExp): string {
  const open = [...html.matchAll(/<([a-z0-9]+)\b[^>]*>/g)].find((m) => attr.test(m[0]))
  if (!open) return ""
  const tag = open[1], start = open.index!
  const re = new RegExp(`<${tag}\\b[^>]*>|</${tag}>`, "g")
  re.lastIndex = start
  let depth = 0
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[0].startsWith("</")) { depth--; if (depth === 0) return html.slice(start, m.index + m[0].length) }
    else if (!m[0].endsWith("/>")) depth++
  }
  return html.slice(start)
}

const P = {
  CC: "app/dashboard/admin/command-center/command-center-client.tsx",
  EF: "app/dashboard/admin/command-center/exceptions-first-panel.tsx",
  PAGE: "app/dashboard/admin/command-center/page.tsx",
  TRUST: "app/dashboard/admin/command-center/trust-meter.tsx",
  ACC: "app/dashboard/admin/command-center/autonomy-accuracy-card.tsx",
  EARN: "app/dashboard/admin/command-center/earned-autonomy-panel.tsx",
  METER: "app/components/onboarding/critical-setup-meter.tsx",
  CS: "lib/onboarding/critical-setup.ts",
  EXC: "lib/kernel/exceptions-first.ts",
}

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__WF.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  console.log(`wave159-wf-guard — tree: ${ROOT}${AT_BASE ? " (BASE)" : ""}`)

  const [CC, EF, TRUST, ACC, EARN, METER, CS, EXC] = await Promise.all([P.CC, P.EF, P.TRUST, P.ACC, P.EARN, P.METER, P.CS, P.EXC].map(load))
  for (const [n, m] of Object.entries({ CC, EF, TRUST, ACC, EARN, METER, CS, EXC })) if (m.__err) console.log(`  (load ${n}: ${m.__err})`)

  // ── fixtures (the WC shapes) ─────────────────────────────────────────────────────────────────────────────────────────────
  const NOW = new Date("2026-03-04T12:00:00Z")
  const hoursAgo = (n: number) => new Date(NOW.getTime() - n * 3_600_000).toISOString()
  const ORDER: string[] = EXC.EXCEPTION_CATEGORY_ORDER ?? []
  const LABEL = (k: string) => EXC.EXCEPTION_CATEGORIES?.[k]?.label ?? k
  const activity = { status: "counted", total: 7, windowStart: "2026-03-03T12:00:00Z", windowEnd: "2026-03-04T12:00:00Z", windowSource: "default_24h", denominator: "governed actions", buckets: [], unbucketed: 0, blindSpots: [] }
  const exception = (over: Record<string, unknown> = {}) => ({ rank: 1, key: "human_intervention:sla_breached", category: "human_intervention", severity: "high", title: "2 overdue approvals", why: "Two drafts have waited more than a day.", count: 2, exposureCents: null, oldestAt: hoursAgo(110), managers: ["campaign_orchestrator"], evidence: { table: "agent_actions", filter: "x", count: 2, via: "x", ids: ["a1", "a2"] }, door: { label: "Decide now", href: "/dashboard/admin/command-center#approval-queue" }, ...over })
  const categories = (published: number, withheld: number, keys: string[] = ORDER) => keys.slice(0, published + withheld).map((k, i) => ({ key: k, label: LABEL(k), reader: "", status: i < published ? "published" : "withheld", count: 0, reason: i < published ? null : "covers the whole brokerage" }))
  const view = (over: Record<string, unknown> = {}) => ({ headline: "", scope: "brokerage", activity, exceptions: [exception()], categories: categories(ORDER.length, 0), handledAutomatically: { total: 7, buckets: [{ key: "x", label: "Messages drafted", count: 7, byStatus: { completed: 7 } }], unbucketed: 0 }, ...over })
  const Panel = fn(EF, "ExceptionsFirstPanel")
  const panel = (p: Record<string, unknown>) => (Panel ? render(h(Panel, { view: view(), shape: "brokerage", scopeLabel: "Whole brokerage", now: NOW, ...p })) : "")
  const act = (over: Record<string, unknown>) => ({ id: "x", brokerageId: "b-fake", status: "proposed", queue: "social", actionType: "publish_social_post", managerKey: "campaign_orchestrator", managerLabel: "Campaign Orchestrator", proposedAt: hoursAgo(110), ageHours: 110, slaLevel: "breached", rationale: "The open house is Sunday.", actionInput: {}, compliance: { status: "clear", manager: "compliance_officer", findings: [] }, managedAgentSessionId: null, ...over })
  const NL = act({ id: "a2", queue: "newsletter", actionType: "approve_newsletter", proposedAt: hoursAgo(30), ageHours: 30, actionInput: { campaign_name: "First-home path", subject_line: "Your first home", content_preview: "A note from Jordan about rates." } })
  const railFor = fn(EF, "decisionRailFor"), Rail = fn(CC, "DecisionRail"), Provider = fn(CC, "DecisionQueueProvider"), Client = fn(CC, "CommandCenterClient"), Jump = fn(CC, "DecisionsJump")
  const railHtml = (userType: string, actions: any[], extra: Record<string, unknown> = {}) => {
    if (!railFor || !Rail || !Provider) return ""
    const r = railFor({ actions, userType, isPlatform: false, ...extra })
    return render(h(Provider, { initial: r.actions, live: r.authority.mode === "decide" }, h(Rail, { authority: r.authority, heldSendTotals: null, autoHandled: null })))
  }
  const plan = () => ({ headline: "One move needs you this week.", totalKnownImpactCents: 0, oneAsk: null, moves: [{ rank: 1, kind: "approval_backlog", title: "Clear Campaign Orchestrator's 2 overdue approvals", managerLabel: "Campaign Orchestrator", manager: "campaign_orchestrator", why: "2 proposals are overdue (of 2 pending).", impactBand: "medium", urgency: 90, estimatedImpactCents: null, needsHuman: true, entityId: null }] })
  const boardData = (over: Record<string, unknown> = {}) => ({
    summary: { activeSessions: 1, idleSessions: 0, erroredSessions: 0, pendingApprovals: 2, breachedApprovals: 2, totalSessions: 1 },
    managerBreakdown: [{ key: "campaign_orchestrator", label: "Campaign Orchestrator", count: 2, breached: 2 }],
    sessions: [{ id: "s1", agentKind: "campaign_orchestrator", status: "running" }, { id: "s2", agentKind: "not_a_manager", status: "idle" }],
    pendingActions: [], dialBatches: [], weeklyPnl: [], cronOwners: [],
    clientDecisions: [{ id: "cd1", source: "client_offer_decision", title: "Seller accepted the offer on 12 Oak St", description: null, dueDate: null, transactionId: null, contactId: null }],
    managerTalk: [], managerActivity: [],
    standup: [{ manager: "campaign_orchestrator", label: "Campaign Orchestrator", activity_24h: 4, needs_human: 2, reaped_24h: 0, headline: "Two campaigns are drafted." }],
    weeklyExecPlan: plan(),
    exceptionsFirst: view(), deliverables: null, roiLedger: null, brokerageTwin: null, economicGraph: null, retentionBoard: null, retentionOutcomes: null,
    skillBoard: null, revenueShareBoard: null, curriculumBoard: null, decisionVelocity: null, heldSendTotals: null, allocationBoard: null,
    ...over,
  })
  const board = (initial: any[], live: boolean, extra: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => {
    if (!Client || !Provider) return ""
    return render(h(Provider, { initial, live }, h(Client, { data: boardData(over), scope: "brokerage", scopeLabel: "Whole brokerage", handled: { count: 7, when: "in the last 24 hours" }, ...extra })))
  }

  // ═══ WF1 — Your AI managers, one closed disclosure ═══════════════════════════════════════════════════════════════════════
  section("WF1 · task: the manager blocks fold under ONE closed \"Your AI managers\" disclosure, its count in the summary")
  {
    const html = board([], true, { decide: { canDecide: true, approvalsPage: 0 } })
    const fold = elementWith(html, /<details\b[^>]*data-managers-fold=/)
    const foldTag = tagWith(html, /data-managers-fold=/)
    const summary = elementWith(fold, /<summary\b/)
    const NOT_FOLDED = (s: string) => !/<details\b[^>]*data-managers-fold=/.test(s)
    check("WF1 POSITIVE CONTROL the finder flags the base board (an always-open section headed \"Managers and approvals\", no fold)",
      NOT_FOLDED('<section aria-labelledby="managers-heading"><header><h2 id="managers-heading">Managers and approvals</h2></header><h3>Managers on duty</h3></section>'))
    check("WF1 POSITIVE the board renders (the fixture is live)", /Campaign Orchestrator/.test(visible(html)) && !/^THREW/.test(html), visible(html).slice(0, 200) || absent("CommandCenterClient"))
    check("WF1 NEGATIVE (red at base) — ONE disclosure, CLOSED while the panel leads, whose summary is the section's heading (h2 \"Your AI managers\") with its count (\"1 manager on duty\" — the roster's registered managers; \"Other AI sessions\" is listed, not counted)",
      !!fold && !/\bopen\b/.test(foldTag.replace(/data-[a-z-]+="[^"]*"/g, "")) && /<h2\b[^>]*id="managers-heading"[^>]*>Your AI managers<\/h2>/.test(summary) && /\b1 manager on duty\b/.test(visible(summary)) && /data-managers-count="1"/.test(summary),
      { tag: foldTag, summary: visible(summary) })
    const inside = (re: RegExp) => re.test(fold)
    check("WF1 NEGATIVE (red at base) — nothing dropped, everything folded: the subtitle, the compliance ledger, the on-duty roster, the week's plan, each manager's standup, the managers' messages and what they finished are all INSIDE the one disclosure",
      inside(/data-managers-subtitle=""/) && inside(/compliance-ledger/) && inside(/data-on-duty="campaign_orchestrator"/) && inside(/<h3\b[^>]*>AI Executive Standup/) && inside(/data-standup=""/) && inside(/aria-label="Managers talking"/) && inside(/aria-label="What the managers did"/),
      { fold: fold.length })
    const h2 = [...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => visible(m[1]))
    check("WF1 POSITIVE (lane WC's rule, kept) — one manager heading: no other h2 among \"Managers and approvals\", \"Managers on duty\", \"AI Executive Standup\", \"Manager standup\", \"Managers talking\", \"What the managers did\"",
      h2.filter((t) => /^(Your AI managers|Managers and approvals|Managers on duty|AI Executive Standup\b.*|Manager standup|Managers talking|What the managers did)$/.test(t)).length === 1, h2)
    check("WF1 POSITIVE what needs a PERSON is not folded away: a client's decision stays above the disclosure, in view",
      /Seller accepted the offer on 12 Oak St/.test(visible(html)) && !/Seller accepted the offer/.test(visible(fold)) && html.indexOf("Seller accepted") < html.indexOf("data-managers-fold"))
    const lead = board([], true, {}, { exceptionsFirst: null })
    check("WF1 POSITIVE with no exceptions-first panel leading the page, the disclosure opens on its own (as the standup always has)",
      /<details\b[^>]*\bopen=""[^>]*data-managers-fold=|<details\b[^>]*data-managers-fold=""[^>]*\bopen=""/.test(lead), tagWith(lead, /data-managers-fold=/))
  }

  // ═══ WF2 — one route to the rail ════════════════════════════════════════════════════════════════════════════════════════
  section("WF2 · task: one route to the rail, with one name")
  {
    const owner = board([act({ id: "a1" }), act({ id: "a3" })], true, { decide: { canDecide: true, approvalsPage: 0 } })
    const sub = elementWith(owner, /data-managers-subtitle=""/)
    const SECOND = (s: string) => /href="#approval-queue"/.test(s) || /Go to Decisions for you/.test(s)
    check("WF2 POSITIVE CONTROL the finder flags the base subtitle's second route (\"Go to Decisions for you\", #approval-queue)",
      SECOND('<p data-managers-subtitle="">The AI managers\' live work. 2 approvals wait on you, decided in Decisions for you. <a href="#approval-queue">Go to Decisions for you</a></p>'))
    check("WF2 NEGATIVE (red at base) — the board's subtitle still says how many and where (the rail's count), and adds no second route to the rail",
      /2 approvals wait on you, decided in Decisions for you/.test(visible(sub)) && !SECOND(sub) && !/Go to Decisions for you/.test(visible(owner)), visible(sub))
    const jumpEl = Jump && Provider ? h(Jump, { canDecide: true }) : null
    const withProvider = (props: Record<string, unknown>) => (Provider && Panel ? render(h(Provider, { initial: [act({ id: "a1" })], live: true }, h(Panel, { view: view(), shape: "brokerage", scopeLabel: "Whole brokerage", now: NOW, decisionsJump: jumpEl, ...props }))) : "")
    const toRail = withProvider({ verdict: { mayDecide: true, door: null, decidedBy: null, mine: 2, of: 2 } })
    const elsewhere = withProvider({ view: view({ exceptions: [exception({ key: "transaction_at_risk:1", category: "transaction_at_risk", door: { label: "Open the at-risk deals", href: "/dashboard/transactions" } })] }) })
    const routes = (html: string) => (html.match(/href="[^"]*#approval-queue"/g) ?? []).length
    check("WF2 POSITIVE CONTROL a hero that opens another page still gets the masthead's labelled \"Decisions for you\" control (the finder sees the control it judges)",
      /data-masthead-scope=""[\s\S]*?data-decisions-jump="1"/.test(elsewhere) && /href="\/dashboard\/transactions"/.test(elsewhere), visible(elsewhere).slice(0, 300))
    check("WF2 NEGATIVE (red at base) — the owner's hero door IS the route to the rail (\"Decide now\"), so the masthead draws no second control: one link to the rail in the panel's masthead and hero",
      !/data-decisions-jump=/.test(toRail) && /data-verdict="decide"[^>]*>|href="[^"]*#approval-queue"[^>]*data-verdict="decide"/.test(toRail) && routes(toRail) === 1, { routes: routes(toRail), jump: /data-decisions-jump=/.test(toRail) })
    const lead = fn(EF, "setupLeadFor") && fn(CS, "composeSetupReadiness") ? EF.setupLeadFor(CS.composeSetupReadiness({ role: "brokerage_admin", facts: CS.emptyCriticalSetupFacts("brokerage") })) : null
    const setupQueue = lead ? withProvider({ view: view({ exceptions: [] }), setup: lead, queueWaiting: 2 }) : ""
    const setupNone = lead ? withProvider({ view: view({ exceptions: [] }), setup: lead, queueWaiting: 0 }) : ""
    check("WF2 NEGATIVE (red at base) — the setup hero that links the queue (\"Open the approval queue\") is that route: no masthead control beside it; with nothing waiting the control is drawn",
      /Open the approval queue \(2 decisions waiting\)/.test(visible(setupQueue)) && !/data-decisions-jump=/.test(setupQueue) && /data-decisions-jump=/.test(setupNone), { queue: /data-decisions-jump=/.test(setupQueue), none: /data-decisions-jump=/.test(setupNone) })
  }

  // ═══ WF3 — one trust card ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("WF3 · task: \"Autonomy is earned\", \"Earned autonomy\" and \"Manager trust\" are ONE card")
  {
    const Trust = fn(TRUST, "TrustMeter"), Acc = fn(ACC, "AutonomyAccuracyCard"), Earn = fn(EARN, "EarnedAutonomyPanel")
    const summary = { earned: 0, supervised: 1, gathering: 0, held: 0, heldCounted: true, holdWindowDays: 30, hasSignal: true }
    const one = Trust && Acc && Earn ? render(h(Trust, { outcomes: {}, feedback: {} }, h(Acc, { summary }), h(Earn, { grants: [] }))) : ""
    const CHROME = (cls: string) => /(^|\s)border(\s|$)/.test(cls) && /(^|\s)rounded-(lg|panel)(\s|$)/.test(cls)
    check("WF3 POSITIVE CONTROL the chrome finder flags a card of its own (\"rounded-lg border bg-card p-4\")", CHROME("rounded-lg border bg-card p-4"))
    const cards = [...one.matchAll(/data-trust-card="(\d+)"/g)]
    const parts = [...one.matchAll(/<div[^>]*data-trust-part="[^"]*"[^>]*>/g)].length
    const innerChrome = [tagWith(one, /data-autonomy-accuracy=/), tagWith(one, /data-earned-autonomy-empty=/)].map(classOf)
    check("WF3 NEGATIVE (red at base) — ONE card (data-trust-card, an h2 \"Manager trust\") holding three parts: the decision record, the accuracy glance (\"Autonomy is earned\") and the standing permissions — and neither part draws a card of its own",
      cards.length === 1 && cards[0][1] === "3" && parts === 3 && /<h2\b[^>]*>Manager trust<\/h2>/.test(one) && /Autonomy is earned/.test(visible(one)) && /Standing permissions/.test(visible(one)) && innerChrome.every((c) => !CHROME(c)) && /data-autonomy-accuracy=""/.test(one) && /data-earned-autonomy-empty=""/.test(one),
      { cards: cards.length, parts, innerChrome, text: visible(one).slice(0, 300) })
    const alone = Trust ? render(h(Trust, { outcomes: {}, feedback: {} })) : ""
    const unread = Trust ? render(h(Trust, { outcomes: null, feedback: {} }, Acc ? h(Acc, { summary }) : null)) : ""
    check("WF3 POSITIVE nothing counted and no parts is still the one line (data-trust-empty, no card) — lane WC's empty state kept",
      /data-trust-empty=""/.test(alone) && !/data-trust-card=/.test(alone) && /No approvals or rejections counted yet/.test(visible(alone)))
    check("WF3 NEGATIVE (red at base) — fail closed: a record that could not be counted says so inside the card, never as \"nothing counted yet\"",
      /data-trust-unread=""/.test(unread) && /could not be counted/.test(visible(unread)) && !/No approvals or rejections counted yet/.test(visible(unread)), visible(unread).slice(0, 300))
    const PLUMBING = /proposes the grant on the feed|\bstanding autonomy\b|Standing moves/i
    check("WF3 POSITIVE CONTROL the jargon finder recognises the base words", PLUMBING.test("it proposes the grant on the feed") && PLUMBING.test("Standing moves you granted"))
    const earnSrc = code(P.EARN)
    check("WF3 NEGATIVE (red at base) — plain words for the grant: \"it asks you first\", never \"proposes the grant on the feed\" or \"standing moves\"",
      /it asks you first/.test(visible(one)) && !PLUMBING.test(visible(one)) && !PLUMBING.test(earnSrc), visible(one).slice(-300))
    const askPlan = { ...plan(), oneAsk: { rank: 1, kind: "approval_backlog", title: "Clear Campaign Orchestrator's 2 overdue approvals" } }
    const askText = visible(board([], true, { decide: { canDecide: true, approvalsPage: 0 } }, { weeklyExecPlan: askPlan }))
    const ASK_JARGON = /\bThe one ask\b/
    check("WF3 POSITIVE CONTROL the jargon finder recognises the base mark (\"The one ask\")", ASK_JARGON.test("Clear the backlog The one ask"))
    check("WF3 NEGATIVE (red at base) — the week's first move for a person is marked \"Needs you first\" (the other moves' \"needs you\", first), once, never \"The one ask\"",
      (askText.match(/Needs you first/g) ?? []).length === 1 && !ASK_JARGON.test(askText), askText.match(/.{0,80}(Needs you first|The one ask).{0,40}/)?.[0] ?? askText.slice(0, 200))
    const page = code(P.PAGE)
    const trustEl = /<TrustMeter\b[\s\S]*?<\/TrustMeter>/.exec(page)?.[0] ?? ""
    const afterEl = /after=\{<>[\s\S]*?<\/>\}/.exec(page)?.[0] ?? ""
    check("WF3 NEGATIVE (red at base) — page.tsx hands the accuracy glance and the standing permissions to the trust card as its parts, and they are no longer cards of the `after` slot",
      /<AutonomyAccuracyCard summary=\{autonomyAccuracy\} \/>/.test(trustEl) && /<EarnedAutonomyPanel grants=\{earned\.grants\} \/>/.test(trustEl) && !!afterEl && !/<AutonomyAccuracyCard\b|<EarnedAutonomyPanel\b/.test(afterEl), { trust: trustEl.length, after: afterEl.length })
  }

  // ═══ WF4 — the decisions before the setup grid ═══════════════════════════════════════════════════════════════════════════
  section("WF4 · responsive: on a phone (reading order) the decisions come before the setup checklist's grid")
  {
    const lead = fn(EF, "setupLeadFor") && fn(CS, "composeSetupReadiness") ? EF.setupLeadFor(CS.composeSetupReadiness({ role: "brokerage_admin", facts: CS.emptyCriticalSetupFacts("brokerage") })) : null
    const html = panel({ rail: h("aside", { "data-rail-fixture": "" }, "RAIL"), setup: lead, setupCard: h("div", { "data-setup-fixture": "" }, "SETUP GRID") })
    // PIN MOVED (wave 159 round QZ pass 9k, lane WK2): the finders read the bare words "data-decision-rail" and "data-hero", and the
    // first of these is also in the work column's class (`xl:[&>[data-decision-rail]]:mb-0`), which comes before everything — so the
    // order read the class, never the rail, and the dark hero (no data-hero attribute) read as -1. The check went red only when the
    // hero gained a `data-hero-note` span. They now read the ATTRIBUTES and the hero's article; the rule is unchanged.
    const RAIL_AT = (s: string) => s.indexOf('data-decision-rail=""'), SETUP_AT = (s: string) => s.indexOf('data-setup-card=""')
    const HERO_AT = (s: string) => s.search(/<article\b[^>]*(?:aria-labelledby="next-best-action"|data-hero=)/)
    const BEFORE = (s: string) => RAIL_AT(s) >= 0 && SETUP_AT(s) >= 0 && RAIL_AT(s) < SETUP_AT(s)
    check("WF4 POSITIVE CONTROL the order finder flags the base order (hero, setup grid, then the rail)", !BEFORE('<article data-hero=""></article><div data-setup-card=""></div><div data-decision-rail=""></div>'))
    check("WF4 NEGATIVE (red at base) — something ranked leads with setup unfinished: the rail follows the hero and the setup grid follows the rail; from 1280px the rail still floats right (xl:float-right) and the grid narrows beside it (xl:flow-root)",
      BEFORE(html) && hasClass(classOf(tagWith(html, /data-decision-rail=/)), "xl:float-right") && hasClass(classOf(tagWith(html, /data-setup-card=/)), "xl:flow-root") && HERO_AT(html) >= 0 && HERO_AT(html) < RAIL_AT(html),
      { hero: HERO_AT(html), rail: RAIL_AT(html), setup: SETUP_AT(html) })
    check("WF4 POSITIVE CONTROL the order finders read the attributes, not the work column's class (which names data-decision-rail first)",
      RAIL_AT('<div class="xl:[&>[data-decision-rail]]:mb-0"><article aria-labelledby="next-best-action"></article><div data-decision-rail=""></div></div>') > HERO_AT('<div class="xl:[&>[data-decision-rail]]:mb-0"><article aria-labelledby="next-best-action"></article><div data-decision-rail=""></div></div>')
        && HERO_AT('<div class="xl:[&>[data-decision-rail]]:mb-0"><article aria-labelledby="next-best-action"></article></div>') > 0)
  }

  // ═══ WF5 — correctness, decided by the code ═════════════════════════════════════════════════════════════════════════════
  section("WF5 · correctness: one age for one draft; the folded setup sentence; agent capacity; areas said once; where it is decided")
  {
    // (a) one age
    const tileOf = (html: string) => visible(/<li\b[^>]*>(?:(?!<\/li>)[\s\S])*?Oldest waiting(?:(?!<\/li>)[\s\S])*?<\/li>/.exec(html)?.[0] ?? "")
    const html = panel({})
    const card = railHtml("broker_owner", [act({ id: "a1" })])
    const base = (hours: number) => { const d = Math.floor(hours / 24); return `${d} days` }
    check("WF5a POSITIVE CONTROL the base rule (whole days rounded down) reads 110 hours as \"4 days\", the card's as \"5 days\" — the disagreement this check is for", base(110) === "4 days" && Math.round(110 / 24) === 5)
    check("WF5a NEGATIVE (red at base) — a draft proposed 110 hours ago reads \"Oldest waiting 5 days\" on the glance and \"Proposed 5 days ago\" on its card — the same age, the card's rule",
      /^Oldest waiting 5 days\b/.test(tileOf(html)) && /Proposed 5 days ago/.test(visible(card)), { tile: tileOf(html), card: /Proposed [^;.]+/.exec(visible(card))?.[0] })
    const hours = panel({ view: view({ exceptions: [exception({ oldestAt: hoursAgo(30) })] }) })
    check("WF5a POSITIVE under 48 hours both say hours (\"30 hours\"), as the card does", /^Oldest waiting 30 hours\b/.test(tileOf(hours)), tileOf(hours))
    // (b) the folded setup sentence
    const Meter = fn(METER, "CriticalSetupMeter")
    const readiness = fn(CS, "composeSetupReadiness") && fn(CS, "emptyCriticalSetupFacts") ? CS.composeSetupReadiness({ role: "brokerage_admin", facts: CS.emptyCriticalSetupFacts("brokerage") }) : null
    const countLine = (fold: boolean) => (Meter && readiness ? visible(elementWith(render(h(Meter, { readiness, heading: "Finish your setup", foldSteps: fold })), /data-setup-count/)) : "")
    check("WF5b POSITIVE CONTROL unfolded, the steps ARE below and the sentence still says so (\"each step below\")", /each step below says what does not work until it is done/.test(countLine(false)), countLine(false))
    check("WF5b NEGATIVE (red at base) — folded behind \"Show the N open setup steps\", the sentence points to the list instead of \"each step below\"",
      /open the list of steps to see what does not work until each one is done/.test(countLine(true)) && !/each step below/.test(countLine(true)), countLine(true))
    // (c) agent capacity vs Your agents
    const cat = (k: string, status: "published" | "withheld") => ({ key: k, label: LABEL(k), reader: "", status, count: 0, reason: status === "published" ? null : "covers the whole brokerage" })
    const others = ORDER.filter((k) => k !== "agent_capacity")
    const capKeys = ORDER.includes("agent_capacity") ? ["agent_capacity", others[0]] : []
    const officeView = view({ scope: "narrow", categories: [...others.slice(1).map((k) => cat(k, "published")), ...capKeys.map((k) => cat(k, "withheld"))] })
    const office = (unit: string | null) => visible(elementWith(panel({ shape: "office_broker", scopeLabel: "Harbor Office", view: officeView, agentsUnit: unit }), /<ul\b[^>]*aria-label="Areas not checked"/))
    check("WF5c POSITIVE CONTROL without a \"Your agents\" card on the page there is no clause to make (the finder reads the list it judges)", capKeys.length > 1 && /Agent capacity problems/.test(office(null)) && !/may need a hand/.test(office(null)), office(null))
    check("WF5c NEGATIVE (red at base) — a withheld agent-capacity area says what it measures (each agent's workload, brokerage-wide) and what \"Your agents\" covers (who in your office may need a hand, not their workload)",
      /Agent capacity problems measures each agent's workload across the whole brokerage at once\./.test(office("office")) && /lists who in your office may need a hand this week, not how much work each one carries/.test(office("office")) && !/is not shown in this view/.test(office("office")), office("office"))
    // (d) the areas not checked, said once
    const partial = panel({ shape: "office_broker", scopeLabel: "Harbor Office", view: view({ scope: "narrow", categories: categories(ORDER.length - 2, 2) }) })
    const headline = visible(/<p[^>]*role="status"[^>]*>([\s\S]*?)<\/p>/.exec(partial)?.[1] ?? "")
    const note = visible(elementWith(partial, /data-money-note=""/))
    const listed = visible(elementWith(partial, /<ul\b[^>]*aria-label="Areas not checked"/))
    const RESTATED = /\bnot checked\b|areas? (?:were|was) not checked|not counted\b/
    check("WF5d POSITIVE CONTROL the finder recognises the base headline and footnote words", RESTATED.test("2 areas were not checked for your office.") && RESTATED.test("and the 2 areas not checked are not counted"))
    check("WF5d NEGATIVE (red at base) — the areas withheld from the office's view are said ONCE, by the list that names them: not in the headline, not in the money footnote",
      /^2 areas are not shown in this view/.test(listed) && !RESTATED.test(headline) && !!note && !RESTATED.test(note), { headline, note, listed: listed.slice(0, 120) })
    // (e) where it is decided — the page's wiring
    const page = code(P.PAGE)
    const DEFAULT_RE = /const chosen = keys\.includes\(authorityParam as never\) \? \(authorityParam as keyof typeof authority\.DECISION_DOMAINS\) : approvalsPage\.length > 0 \? "campaign" : "routine_message"/
    const KINDS_RE = /approvalsPageKinds: inspector\.chosen === "campaign" \? \(rail\.authority\.approvalsPage\?\.kinds \?\? null\) : null/
    check("WF5e POSITIVE CONTROL the wiring finders fail the base page (routine messages for every seat; the kinds under any domain)",
      !DEFAULT_RE.test(`const chosen = keys.includes(authorityParam as never) ? (authorityParam as keyof typeof authority.DECISION_DOMAINS) : "routine_message"`) && !KINDS_RE.test(`approvalsPageKinds: rail.authority.approvalsPage?.kinds ?? null`))
    const approvalsAt = page.indexOf("let approvalsPage: string[] = []"), inspectorAt = page.indexOf("const chosen = ")
    check("WF5e NEGATIVE (red at base) — \"Where it is decided\" opens on the domain of what waits on this seat (an Approvals-page item is a campaign piece), is read after the Approvals page's answer, and names the Approvals page only under that domain",
      DEFAULT_RE.test(page) && KINDS_RE.test(page) && approvalsAt > 0 && inspectorAt > approvalsAt)
    const Inspector = fn(EF, "AuthorityInspectorPanel")
    const general = { ok: true, domain: "routine_message", label: "Routine client messages", who: "x", protectedRule: null, actWords: null, machine: "x", door: "Command Center decision cards and mobile approvals", resourceLabel: "", ownerName: null, you: { may: true, why: "x", within: "x" }, decidedBy: null, reason: "x", askWho: null, people: [], lens: { kind: "brokerage", words: "" }, machineGrants: [] }
    const where = Inspector ? visible(/<dt[^>]*>Where it is decided<\/dt><dd[^>]*>([\s\S]*?)<\/dd>/.exec(render(h(Inspector, { view: { domains: [{ key: "routine_message", label: "Routine client messages" }], chosen: "routine_message", general, protectedAct: null, refusal: null, approvalsPageKinds: null } })))?.[1] ?? "") : ""
    check("WF5e POSITIVE the client-message door, with nothing handed for it, reads its own door alone", where === "Command Center decision cards and mobile approvals.", where)
    // (f) plain words
    const lens = code(P.EF)
    check("WF5f POSITIVE CONTROL the finder recognises the base lens", /recorded access/.test("The offices your recorded access covers"))
    check("WF5f NEGATIVE (red at base) — the office broker's lens says \"the offices you have access to\", not \"recorded access\"",
      !/recorded access/.test(visible(panel({ shape: "office_broker", scopeLabel: "Harbor Office" })) + lens) && /The offices you have access to/.test(visible(panel({ shape: "office_broker", scopeLabel: "Harbor Office" }))))
  }

  // ═══ WF6 — the team lead's one decision, named ═══════════════════════════════════════════════════════════════════════════
  section("WF6 · substance: the team lead's decision on the Approvals page is identifiable")
  {
    const rail = railHtml("team_lead", [NL], { approvalsPage: ["a2"] })
    const block = elementWith(rail, /data-approvals-page-yours=/)
    const r = railFor ? railFor({ actions: [NL], userType: "team_lead", isPlatform: false, approvalsPage: ["a2"] }) : null
    check("WF6 POSITIVE CONTROL the finder sees the base block as a bare link (no item named)", !/data-approvals-page-item=|<article\b/.test('<p data-approvals-page-yours="1"><a href="/approvals">Open the Approvals page</a></p>'))
    // PIN MOVED (wave 159 round QZ pass 9k, lane WK2 — test:wave159-wk K7 / K23; the review, team lead: "the decision item is a flat
    // grey text block … no deadline, no owner or drafter"; fix: "render the same decision card in read-only form"). The pin read the
    // grey row's line ("Newsletter “First-home path” · proposed 30 hours ago · overdue"); the RULE held — the item is identifiable
    // from what the loader holds: its kind, its campaign name, its age in the card's words and that it is overdue — is now read on
    // the card: the eyebrow ("Newsletter"), the title, the Proposed row and the status.
    const card = elementWith(block, /^<article aria-labelledby="decision-/)
    const fields = [...card.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt><dd[^>]*>([\s\S]*?)<\/dd>/g)].map((m) => [visible(m[1]), visible(m[2])] as const)
    const dd = (dt: string) => fields.find(([d]) => d === dt)?.[1] ?? ""
    check("WF6 NEGATIVE (red at base) — the rail names it from what the loader holds: kind (\"Newsletter\"), campaign name (the card's title \"First-home path\"), age (\"Proposed 30 hours ago\") and overdue",
      !!card && /Campaign Orchestrator · (?:, )?Newsletter/.test(visible(card)) && visible(elementWith(card, /^<h3\b/)) === "First-home path" && /^30 hours ago/.test(dd("Proposed")) && /\bOverdue\b/.test(visible(card)), { text: visible(card).slice(0, 300), fields })
    // PIN MOVED (wave 159 round QZ pass 9i, lane WK — test:wave159-wk K6) and AGAIN (pass 9k, lane WK2 — test:wave159-wk K7): the item
    // carried a bounded opening (APPROVALS_PAGE_OPENING, now tombstoned); it is now the read-only card of the item, the draft as the
    // loader holds it. The rule held: the rail of a review seat holds no card it may decide (no actions), the item is named from what
    // the loader holds, and an item the Approvals page does not admit carries nothing (decisionRailFor gives it no card at all).
    const notAdmitted = railFor ? railFor({ actions: [NL], userType: "team_lead", isPlatform: false }) : null
    const c0 = r?.authority.approvalsPage?.cards?.[0] ?? null
    check("WF6 NEGATIVE (red at base) — decisionRailFor carries the admitted item as its read-only card (the campaign name, overdue, the stored preview): the rail of a review seat still holds no card it may decide, and an item it is not admitted for carries nothing",
      !!r && r.actions.length === 0 && r.authority.approvalsPage?.cards?.length === 1 && c0?.actionInput?.campaign_name === "First-home path" && c0?.slaLevel === "breached"
        && c0?.actionInput?.content_preview === "A note from Jordan about rates." && !!notAdmitted && notAdmitted.actions.length === 0 && !notAdmitted.authority.approvalsPage,
      r ? r.authority.approvalsPage : absent("decisionRailFor"))
    // PIN MOVED (wave 159 round QZ pass 9k, lane WK2): the block's own markup holds no heading (the card's title is the card's own).
    const own = block.replace(/<article\b[\s\S]*?<\/article>/g, "")
    check("WF6 POSITIVE the one link is still the one link (lane WC): the Approvals page, \"Open the Approvals page\"; no button, no heading of the block's own",
      (block.match(/<a\b/g) ?? []).length === 1 && /<a href="\/approvals"[^>]*>Open the Approvals page/.test(block) && !/<h3\b/.test(own))
    // PIN MOVED (wave 159 round QZ pass 9k, lane WK2): a newsletter with no recorded name is titled by the action's own words
    // (titleOf → labelOf), never an invented title — "A newsletter with no name recorded" was the grey row's words.
    const unnamedCard = elementWith(elementWith(railHtml("team_lead", [{ ...NL, actionInput: {} }], { approvalsPage: ["a2"] }), /data-approvals-page-yours=/), /^<article aria-labelledby="decision-/)
    const unnamedTitle = visible(elementWith(unnamedCard, /^<h3\b/))
    check("WF6 POSITIVE a card with no recorded name is titled by the action's own words — never an invented title", !!unnamedTitle && !/First-home path/.test(unnamedTitle) && /newsletter/i.test(unnamedTitle), unnamedTitle)
  }

  // ═══ WF7 — a review seat's agents beside the short rail ═══════════════════════════════════════════════════════════════════
  section("WF7 · identity: a review seat's own agents read in the rail's column, under the short rail")
  {
    const page = code(P.PAGE)
    const WIRED = (s: string) => /const agentsBesideRail = !!agentsCard && rail\.authority\.mode === "review"/.test(s) && /const railSlot = agentsBesideRail \? <div className="flex flex-col gap-6" data-rail-with-agents="">\{decisionRail\}\{agentsCard\}<\/div> : decisionRail/.test(s) && /<ExceptionsFirstPanel\b[^>]*\brail=\{railSlot\}/.test(s) && /\{agentsBesideRail \? null : agentsCard\}/.test(s)
    check("WF7 POSITIVE CONTROL the wiring finder fails the base page (the agents card only among the cards after the rail)", !WIRED(`rail={decisionRail} after={<>{agentPulse ? <YourAgentsCard pulse={agentPulse.pulse} /> : null}</>}`))
    check("WF7 NEGATIVE (red at base) — page.tsx puts a review seat's \"Your agents\" in the rail's column, under the rail, and keeps it among the cards for a deciding seat — drawn once either way",
      WIRED(page) && (page.match(/<YourAgentsCard\b/g) ?? []).length === 1)
    const html = panel({ rail: h("div", { className: "flex flex-col gap-6", "data-rail-with-agents": "" }, h("section", { id: "approval-queue" }, "RAIL"), h("section", { id: "your-agents" }, "AGENTS")) })
    const slot = elementWith(html, /data-decision-rail=""/)
    check("WF7 POSITIVE rendered, the agents sit inside the floated rail column, after the rail", /id="approval-queue"[\s\S]*id="your-agents"/.test(slot) && hasClass(classOf(tagWith(html, /data-decision-rail=""/)), "xl:float-right"))
  }

  // ═══ WF8 — the chain ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("WF8 · the guard chain runs this guard exactly once, after test:wave159-vf")
  {
    const pkg = (() => { try { return JSON.parse(raw("package.json")) } catch { return {} } })()
    const chain = String(pkg?.scripts?.guard ?? "")
    const at = chain.search(/npm run test:wave159-wf(?![\w-])/), vf = chain.search(/npm run test:wave159-vf(?![\w-])/)
    check("WF8 NEGATIVE (red at base) — test:wave159-wf runs this file, and the chain runs it exactly once, after test:wave159-vf",
      pkg?.scripts?.["test:wave159-wf"] === "tsx scripts/wave159-wf-guard.ts" && (chain.match(/npm run test:wave159-wf(?![\w-])/g) ?? []).length === 1 && vf >= 0 && at > vf, { script: pkg?.scripts?.["test:wave159-wf"] ?? null, at, vf })
  }

  console.log(`\n${failed === 0 ? "WAVE159_WF_PASS" : "WAVE159_WF_FAIL"} — ${passed} passed, ${failed} failed${AT_BASE ? " (BASE tree)" : ""}`)
  if (fails.length) console.log(`failed: ${fails.join(" | ")}`)
  console.log("BLIND SPOTS: no browser — the fold, the order and the float are judged on the markup and class tokens they rest on; page.tsx wiring is read from stripped source; the shell header's Decisions / Inbox controls and the office banner are not this guard's (CROSS-LANE, report 159WF).")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
